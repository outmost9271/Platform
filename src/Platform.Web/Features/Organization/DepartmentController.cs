using System.Net.Mime;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Localization;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Organization;

/// <summary>
/// Organization department management APIs.
/// </summary>
[RequireAdmin]
[ApiController]
[Route("api/admin/departments")]
[Produces(MediaTypeNames.Application.Json)]
[ProducesResponseType(typeof(RequestResponse), StatusCodes.Status401Unauthorized)]
[ProducesResponseType(typeof(RequestResponse), StatusCodes.Status403Forbidden)]
public class DepartmentController(AppDbContext context, IStringLocalizer<Program> localizer) : ControllerBase
{
    /// <summary>
    /// Get a flat department list with direct member counts. The client builds the tree from ParentId.
    /// </summary>
    [HttpGet("tree")]
    [ProducesResponseType(typeof(DepartmentModel[]), StatusCodes.Status200OK)]
    public async Task<IActionResult> Tree(CancellationToken token = default)
    {
        var departments = await context.Departments.AsNoTracking()
            .OrderBy(d => d.SortOrder).ThenBy(d => d.Name)
            .ToArrayAsync(token);

        var leaderIds = departments.Where(d => d.LeaderId.HasValue)
            .Select(d => d.LeaderId!.Value).Distinct().ToArray();
        var leaders = await LeaderDetails(context.Users.AsNoTracking().Where(user => leaderIds.Contains(user.Id)))
            .ToDictionaryAsync(leader => leader.Id, token);

        var memberCounts = await context.Users.AsNoTracking()
            .Where(u => u.PrimaryDepartmentId.HasValue)
            .GroupBy(u => u.PrimaryDepartmentId!.Value)
            .Select(g => new { DepartmentId = g.Key, Count = g.Count() })
            .ToDictionaryAsync(g => g.DepartmentId, g => g.Count, token);

        return Ok(departments.Select(department =>
        {
            var leader = department.LeaderId is Guid id ? leaders.GetValueOrDefault(id) : null;
            return DepartmentModel.FromDepartment(department, memberCounts.GetValueOrDefault(department.Id),
                leader?.Name, leader?.UserName);
        }).ToArray());
    }

    /// <summary>
    /// Create a department.
    /// </summary>
    [HttpPost]
    [ProducesResponseType(typeof(DepartmentModel), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> Create([FromBody] DepartmentEditModel model, CancellationToken token = default)
    {
        var name = model.Name.Trim();
        if (name.Length == 0)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Model_ValidationFailed)]));

        var parentId = model.ParentId ?? Department.HeadquartersId;
        if (await HasDuplicateName(name, parentId, null, token))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_DuplicateName)]));

        if (!await RelationsExist(parentId, model.LeaderId, token))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_RelationNotFound)]));

        var now = DateTimeOffset.UtcNow;
        var department = new Department
        {
            Name = name,
            ParentId = parentId,
            LeaderId = model.LeaderId,
            SortOrder = model.SortOrder,
            CreatedAtUtc = now,
            UpdatedAtUtc = now
        };

        await context.Departments.AddAsync(department, token);
        await context.SaveChangesAsync(token);

        var leader = await GetLeaderAsync(department.LeaderId, token);
        return Ok(DepartmentModel.FromDepartment(department, 0, leader?.Name, leader?.UserName));
    }

    /// <summary>
    /// Update a department, including its parent and leader.
    /// </summary>
    [HttpPut("{id:guid}")]
    [ProducesResponseType(typeof(DepartmentModel), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Update(Guid id, [FromBody] DepartmentEditModel model,
        CancellationToken token = default)
    {
        var department = await context.Departments.SingleOrDefaultAsync(d => d.Id == id, token);
        if (department is null)
            return NotFound(new RequestResponse(localizer[nameof(Resources.Program.Department_NotFound)],
                StatusCodes.Status404NotFound));

        var name = model.Name.Trim();
        if (name.Length == 0)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Model_ValidationFailed)]));

        var isHeadquarters = id == Department.HeadquartersId;
        if (isHeadquarters && model.ParentId.HasValue)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_RootProtected)]));

        Guid? parentId = isHeadquarters ? null : model.ParentId ?? Department.HeadquartersId;
        if (await HasDuplicateName(name, parentId, id, token))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_DuplicateName)]));

        if (!await RelationsExist(parentId, model.LeaderId, token))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_RelationNotFound)]));

        var departments = await context.Departments.AsNoTracking().ToArrayAsync(token);
        if (DepartmentHierarchy.WouldCreateCycle(id, parentId, departments))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_CircularReference)]));

        department.Name = name;
        department.ParentId = parentId;
        department.LeaderId = model.LeaderId;
        department.SortOrder = model.SortOrder;
        department.UpdatedAtUtc = DateTimeOffset.UtcNow;
        await context.SaveChangesAsync(token);

        var leader = await GetLeaderAsync(department.LeaderId, token);
        var memberCount = await context.Users.CountAsync(u => u.PrimaryDepartmentId == id, token);
        return Ok(DepartmentModel.FromDepartment(department, memberCount, leader?.Name, leader?.UserName));
    }

    /// <summary>
    /// Delete an empty leaf department.
    /// </summary>
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken token = default)
    {
        var department = await context.Departments.SingleOrDefaultAsync(d => d.Id == id, token);
        if (department is null)
            return NotFound(new RequestResponse(localizer[nameof(Resources.Program.Department_NotFound)],
                StatusCodes.Status404NotFound));

        if (id == Department.HeadquartersId)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_RootProtected)]));

        if (await context.Departments.AnyAsync(d => d.ParentId == id, token))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_HasChildren)]));

        if (await context.Users.AnyAsync(u => u.PrimaryDepartmentId == id, token))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_HasUsers)]));

        context.Departments.Remove(department);
        await context.SaveChangesAsync(token);
        return Ok();
    }

    private sealed record LeaderDetail(Guid Id, string? Name, string? UserName);

    private static IQueryable<LeaderDetail> LeaderDetails(IQueryable<UserInfo> users) => users
        .Select(user => new LeaderDetail(user.Id,
            user.RealName != string.Empty ? user.RealName : user.UserName ?? user.Email, user.UserName));

    private Task<LeaderDetail?> GetLeaderAsync(Guid? id, CancellationToken token) => id is Guid leaderId
        ? LeaderDetails(context.Users.AsNoTracking().Where(user => user.Id == leaderId)).SingleOrDefaultAsync(token)
        : Task.FromResult<LeaderDetail?>(null);

    private async Task<bool> HasDuplicateName(string name, Guid? parentId, Guid? excludedId,
        CancellationToken token)
    {
        var loweredName = name.ToLower();
        return await context.Departments.AnyAsync(d =>
            d.ParentId == parentId && d.Name.ToLower() == loweredName &&
            (!excludedId.HasValue || d.Id != excludedId.Value), token);
    }

    private async Task<bool> RelationsExist(Guid? parentId, Guid? leaderId, CancellationToken token)
    {
        if (parentId.HasValue && !await context.Departments.AnyAsync(d => d.Id == parentId.Value, token))
            return false;

        return !leaderId.HasValue || await context.Users.AnyAsync(u => u.Id == leaderId.Value, token);
    }
}
