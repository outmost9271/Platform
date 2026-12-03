using System.ComponentModel.DataAnnotations;
using Platform.Web.Middlewares;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Platform.Web.Controllers;

[RequireAdmin]
[ApiController]
[Route("api/admin/role-groups")]
public sealed class RoleGroupController(AppDbContext context) : ControllerBase
{
    [HttpGet]
    public Task<RoleGroup[]> Tree(CancellationToken token) =>
        context.RoleGroups.AsNoTracking().OrderBy(group => group.Name).ToArrayAsync(token);

    [HttpPost]
    public Task<IActionResult> Create(RoleGroupEditModel model, CancellationToken token) => Save(null, model, token);

    [HttpPut("{id:guid}")]
    public Task<IActionResult> Update(Guid id, RoleGroupEditModel model, CancellationToken token) => Save(id, model, token);

    private async Task<IActionResult> Save(Guid? id, RoleGroupEditModel model, CancellationToken token)
    {
        var name = model.Name.Trim();
        if (name.Length == 0) return BadRequest();
        Guid? parentId = id == RoleGroup.RootId ? null : model.ParentId ?? RoleGroup.RootId;
        if (id == RoleGroup.RootId && model.ParentId is not null) return BadRequest();

        // Serialize changes to the tree so parallel moves cannot introduce a cycle.
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        await context.Database.ExecuteSqlRawAsync("LOCK TABLE \"RoleGroups\" IN SHARE ROW EXCLUSIVE MODE", token);
        var nodes = await context.RoleGroups.ToDictionaryAsync(group => group.Id, token);
        RoleGroup group;
        if (id is Guid key)
        {
            if (!nodes.TryGetValue(key, out var existing)) return NotFound();
            group = existing;
        }
        else group = new RoleGroup();

        var visited = new HashSet<Guid> { group.Id };
        for (var ancestorId = parentId; ancestorId is Guid ancestor;)
        {
            if (!nodes.TryGetValue(ancestor, out var parent)) return NotFound();
            if (!visited.Add(ancestor)) return BadRequest(new RequestResponse("A group cannot be moved into its own subtree."));
            ancestorId = parent.ParentId;
        }

        if (nodes.Values.Any(node => node.Id != group.Id && node.ParentId == parentId &&
            string.Equals(node.Name, name, StringComparison.OrdinalIgnoreCase)))
            return Conflict(new RequestResponse("A sibling group already has this name."));

        group.Name = name;
        group.ParentId = parentId;
        if (id is null) context.RoleGroups.Add(group);
        await context.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
        return Ok(group);
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken token)
    {
        if (id == RoleGroup.RootId) return BadRequest();
        try
        {
            var deleted = await context.Database.ExecuteSqlAsync($"""
                DELETE FROM "RoleGroups" AS target WHERE target."Id" = {id}
                    AND NOT EXISTS (SELECT 1 FROM "RoleGroups" WHERE "ParentId" = target."Id")
                    AND NOT EXISTS (SELECT 1 FROM "AspNetRoles" WHERE "GroupId" = target."Id")
                    AND NOT EXISTS (SELECT 1 FROM "UserRoleGroupGrants" WHERE "GroupId" = target."Id")
                """, token);
            if (deleted > 0) return NoContent();
            if (!await context.RoleGroups.AnyAsync(group => group.Id == id, token)) return NotFound();
        }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            // A concurrent assignment or move added a reference after the delete began.
        }
        return Conflict(new RequestResponse("Move the child groups and roles and remove employee assignments before deleting this group."));
    }

    [HttpPut("users/{userId:guid}/{groupId:guid}")]
    public async Task<IActionResult> Assign(Guid userId, Guid groupId, CancellationToken token)
    {
        var user = await context.Users.AsNoTracking().SingleOrDefaultAsync(user => user.Id == userId, token);
        if (user is null) return NotFound();
        if (user.Role != Role.User) return BadRequest(new RequestResponse("Business role groups are for standard accounts."));
        try
        {
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "UserRoleGroupGrants" ("UserId", "GroupId") VALUES ({userId}, {groupId})
                ON CONFLICT ("UserId", "GroupId") DO NOTHING
                """, token);
        }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            return NotFound();
        }
        return NoContent();
    }

    [HttpDelete("users/{userId:guid}/{groupId:guid}")]
    public async Task<IActionResult> Revoke(Guid userId, Guid groupId, CancellationToken token)
    {
        await context.UserRoleGroupGrants.Where(grant => grant.UserId == userId && grant.GroupId == groupId)
            .ExecuteDeleteAsync(token);
        return NoContent();
    }
}

public sealed class RoleGroupEditModel
{
    [Required, MaxLength(128)]
    public string Name { get; set; } = string.Empty;
    public Guid? ParentId { get; set; }
}
