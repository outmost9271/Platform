using Platform.Web.Security;
using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Platform.Web.Middlewares;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Platform.Web.Controllers;

[RequireAdmin]
[ApiController]
[Route("api/admin/roles")]
public sealed class BusinessRoleController(AppDbContext context) : ControllerBase
{
    [HttpGet("permissions")]
    public IReadOnlyList<string> Permissions() => PermissionCatalog.Codes;

    [HttpGet]
    public async Task<BusinessRoleModel[]> Roles(CancellationToken token)
    {
        var roles = await context.Roles.AsNoTracking().OrderBy(role => role.Name)
            .Select(role => new { role.Id, role.Name, GroupId = EF.Property<Guid?>(role, "GroupId") }).ToArrayAsync(token);
        var claims = await context.RoleClaims.AsNoTracking().Where(claim => claim.ClaimType == PermissionCatalog.ClaimType)
            .Select(claim => new { claim.RoleId, claim.ClaimValue }).ToArrayAsync(token);
        var byRole = claims.ToLookup(claim => claim.RoleId, claim => claim.ClaimValue!);
        return roles.Select(role => new BusinessRoleModel(role.Id, role.Name!,
            byRole[role.Id].Where(PermissionCatalog.Contains).Distinct().Order(StringComparer.Ordinal).ToArray(),
            role.GroupId)).ToArray();
    }

    [HttpPost]
    [ProducesResponseType<BusinessRoleModel>(StatusCodes.Status200OK)]
    public Task<IActionResult> Create(BusinessRoleEditModel model, CancellationToken token) => Save(null, model, token);

    [HttpPut("{roleId:guid}")]
    [ProducesResponseType<BusinessRoleModel>(StatusCodes.Status200OK)]
    public Task<IActionResult> Update(Guid roleId, BusinessRoleEditModel model, CancellationToken token) =>
        Save(roleId, model, token);

    [HttpDelete("{roleId:guid}")]
    public async Task<IActionResult> Delete(Guid roleId, CancellationToken token)
    {
        var deleted = await context.Roles.Where(role => role.Id == roleId).ExecuteDeleteAsync(token);
        return deleted == 0 ? NotFound() : NoContent();
    }

    [HttpGet("users/{userId:guid}")]
    [ProducesResponseType<Guid[]>(StatusCodes.Status200OK)]
    public async Task<IActionResult> UserRoles(Guid userId, CancellationToken token)
    {
        if (!await context.Users.AnyAsync(user => user.Id == userId, token)) return NotFound();
        return Ok(await context.UserRoles.Where(grant => grant.UserId == userId)
            .Select(grant => grant.RoleId).ToArrayAsync(token));
    }

    [HttpGet("users/{userId:guid}/assignment")]
    [ProducesResponseType<RoleAssignmentModel>(StatusCodes.Status200OK)]
    public async Task<IActionResult> UserAssignment(Guid userId, CancellationToken token)
    {
        if (!await context.Users.AnyAsync(user => user.Id == userId, token)) return NotFound();
        return Ok(new RoleAssignmentModel(
            await context.UserRoles.Where(grant => grant.UserId == userId).Select(grant => grant.RoleId).ToArrayAsync(token),
            await PermissionCatalog.DepartmentRoleIds(context, userId: userId).Union(PermissionCatalog.GroupRoleIds(context, userId))
                .ToArrayAsync(token),
            await context.UserRoleGroupGrants.Where(grant => grant.UserId == userId)
                .Select(grant => grant.GroupId).ToArrayAsync(token)));
    }

    [HttpGet("departments/{departmentId:guid}/assignment")]
    [ProducesResponseType<RoleAssignmentModel>(StatusCodes.Status200OK)]
    public async Task<IActionResult> DepartmentAssignment(Guid departmentId, CancellationToken token)
    {
        if (!await context.Departments.AnyAsync(department => department.Id == departmentId, token)) return NotFound();
        return Ok(new RoleAssignmentModel(
            await context.DepartmentRoleGrants.Where(grant => grant.DepartmentId == departmentId)
                .Select(grant => grant.RoleId).ToArrayAsync(token),
            await PermissionCatalog.DepartmentRoleIds(context, departmentId).Distinct().ToArrayAsync(token)));
    }

    [HttpPut("departments/{departmentId:guid}/{roleId:guid}")]
    public async Task<IActionResult> AssignDepartment(Guid departmentId, Guid roleId, CancellationToken token)
    {
        try
        {
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "DepartmentRoleGrants" ("DepartmentId", "RoleId") VALUES ({departmentId}, {roleId})
                ON CONFLICT ("DepartmentId", "RoleId") DO NOTHING
                """, token);
        }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            return NotFound();
        }
        return NoContent();
    }

    [HttpDelete("departments/{departmentId:guid}/{roleId:guid}")]
    public async Task<IActionResult> RevokeDepartment(Guid departmentId, Guid roleId, CancellationToken token)
    {
        await context.DepartmentRoleGrants.Where(grant => grant.DepartmentId == departmentId && grant.RoleId == roleId)
            .ExecuteDeleteAsync(token);
        return NoContent();
    }

    [HttpPut("users/{userId:guid}/{roleId:guid}")]
    public async Task<IActionResult> Assign(Guid userId, Guid roleId, CancellationToken token)
    {
        var user = await context.Users.AsNoTracking().SingleOrDefaultAsync(user => user.Id == userId, token);
        if (user is null || !await context.Roles.AnyAsync(role => role.Id == roleId, token)) return NotFound();
        if (user.Role != Role.User) return BadRequest(new RequestResponse("Business roles are for standard accounts."));

        try
        {
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "AspNetUserRoles" ("UserId", "RoleId") VALUES ({userId}, {roleId})
                ON CONFLICT ("UserId", "RoleId") DO NOTHING
                """, token);
        }
        catch (PostgresException error) when (error.SqlState == PostgresErrorCodes.ForeignKeyViolation)
        {
            return NotFound();
        }

        return NoContent();
    }

    [HttpDelete("users/{userId:guid}/{roleId:guid}")]
    public async Task<IActionResult> Revoke(Guid userId, Guid roleId, CancellationToken token)
    {
        await context.UserRoles.Where(grant => grant.UserId == userId && grant.RoleId == roleId)
            .ExecuteDeleteAsync(token);
        return NoContent();
    }

    private async Task<IActionResult> Save(Guid? roleId, BusinessRoleEditModel model, CancellationToken token)
    {
        var name = model.Name.Trim();
        var permissions = model.Permissions.Distinct(StringComparer.Ordinal).ToArray();
        if (name.Length == 0 || permissions.Any(code => code is null || !PermissionCatalog.Contains(code)))
            return BadRequest(new RequestResponse("A role must have a name and may only use built-in permissions."));

        var normalizedName = name.Normalize().ToUpperInvariant();
        if (normalizedName.Length > 256)
            return BadRequest(new RequestResponse("The role name is too long."));

        var role = roleId is null ? new IdentityRole<Guid> { Id = Guid.CreateVersion7() }
            : await context.Roles.SingleOrDefaultAsync(role => role.Id == roleId, token);
        if (role is null) return NotFound();
        if (model.GroupId is Guid groupId && !await context.RoleGroups.AnyAsync(group => group.Id == groupId, token))
            return NotFound(new RequestResponse("Role group not found."));
        role.Name = name;
        role.NormalizedName = normalizedName;
        role.ConcurrencyStamp = Guid.NewGuid().ToString();

        if (roleId is null) context.Roles.Add(role);
        else context.RoleClaims.RemoveRange(await context.RoleClaims.Where(claim => claim.RoleId == role.Id &&
            claim.ClaimType == PermissionCatalog.ClaimType).ToArrayAsync(token));

        var groupProperty = context.Entry(role).Property<Guid?>("GroupId");
        if (model.GroupIdSpecified) groupProperty.CurrentValue = model.GroupId;
        else if (roleId is null) groupProperty.CurrentValue = RoleGroup.RootId;

        context.RoleClaims.AddRange(permissions.Select(code => new IdentityRoleClaim<Guid>
        {
            RoleId = role.Id, ClaimType = PermissionCatalog.ClaimType, ClaimValue = code
        }));

        try
        {
            await context.SaveChangesAsync(token);
        }
        catch (DbUpdateConcurrencyException)
        {
            return Conflict();
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return Conflict(new RequestResponse("A role with this name already exists."));
        }

        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.ForeignKeyViolation })
        {
            return Conflict(new RequestResponse("The role group changed while saving."));
        }

        return Ok(new BusinessRoleModel(role.Id, name, permissions, groupProperty.CurrentValue));
    }
}

public sealed record BusinessRoleModel(Guid Id, string Name, string[] Permissions, Guid? GroupId);

public sealed record RoleAssignmentModel(Guid[] Direct, Guid[] Inherited, Guid[]? Groups = null);

public sealed class BusinessRoleEditModel
{
    [Required, MaxLength(128)]
    public string Name { get; set; } = string.Empty;

    [Required, MaxLength(256)]
    public string[] Permissions { get; set; } = [];

    public Guid? GroupId
    {
        get;
        set
        {
            field = value;
            GroupIdSpecified = true;
        }
    }

    [JsonIgnore]
    public bool GroupIdSpecified { get; private set; }
}
