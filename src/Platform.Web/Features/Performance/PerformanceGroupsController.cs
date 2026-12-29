using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.Account.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Performance;

[RequireAdmin, ApiController, AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[Route("api/admin/performance-groups")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class PerformanceGroupsController(AppDbContext db, IAntiforgery antiforgery) : ControllerBase
{
    public sealed record GroupRequest(
        [Required, MaxLength(100)] string Name,
        Guid LeaderId,
        [Required, MaxLength(99)] Guid[] MemberIds,
        [Required, MinLength(1)] Guid[] ReviewerIds,
        int? Version = null);

    private IQueryable<UserInfo> Candidates => db.Users.AsNoTracking().Where(u => u.EmailConfirmed && !u.IsDisabled);

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken token)
    {
        var users = await Candidates.OrderBy(u => u.RealName).ThenBy(u => u.UserName)
            .Select(u => new { u.Id, name = u.RealName.Trim() == "" ? u.UserName : u.RealName, u.UserName })
            .ToArrayAsync(token);
        var groups = await db.PerformanceGroups.AsNoTracking().OrderBy(g => g.Name)
            .Select(g => new { g.Id, g.Name, g.LeaderId, g.MemberIds, g.ReviewerIds, g.Version })
            .ToArrayAsync(token);
        return Ok(new { requestToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken, users, groups });
    }

    [HttpPost]
    public Task<IActionResult> Create(GroupRequest request, CancellationToken token) => Save(null, request, token);

    [HttpPut("{id}")]
    public Task<IActionResult> Update(Guid id, GroupRequest request, CancellationToken token) => Save(id, request, token);

    private async Task<IActionResult> Save(Guid? id, GroupRequest request, CancellationToken token)
    {
        var name = request.Name.Trim();
        if (id == Guid.Empty || name.Length == 0 || name.Contains('\0')) return BadRequest();
        var ids = request.MemberIds.Concat(request.ReviewerIds).Append(request.LeaderId).ToArray();
        if (ids.Contains(Guid.Empty) || ids.Distinct().Count() != ids.Length ||
            await Candidates.CountAsync(u => ids.Contains(u.Id), token) != ids.Length) return BadRequest();

        PerformanceGroup group;
        if (id is Guid key)
        {
            if (request.Version is not > 0) return BadRequest();
            var existing = await db.PerformanceGroups.AsTracking().SingleOrDefaultAsync(g => g.Id == key, token);
            if (existing is null) return NotFound();
            if (existing.Version != request.Version) return Conflict();
            group = existing;
            group.Version++;
        }
        else
        {
            group = new PerformanceGroup();
            db.PerformanceGroups.Add(group);
        }

        group.Name = name;
        group.LeaderId = request.LeaderId;
        group.MemberIds = request.MemberIds;
        group.ReviewerIds = request.ReviewerIds;
        try
        {
            await db.SaveChangesAsync(token);
            return Ok(new { group.Id, group.Version });
        }
        catch (DbUpdateConcurrencyException)
        {
            return Conflict();
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Conflict(new { code = "duplicate_name" });
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException { SqlState: PostgresErrorCodes.ForeignKeyViolation })
        {
            return BadRequest();
        }
    }
}
