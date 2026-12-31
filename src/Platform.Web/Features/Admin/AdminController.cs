using System.ComponentModel.DataAnnotations;
using System.Net.Mime;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Localization;
using Microsoft.Extensions.Options;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Admin.Models;
using Platform.Web.Features.Organization;
using Platform.Web.Infrastructure.Cache;
using Platform.Web.Infrastructure.Configuration;
using Platform.Web.Infrastructure.Logging;
using Platform.Web.Infrastructure.Storage;
using Platform.Web.Security;

namespace Platform.Web.Features.Admin;

/// <summary>
/// Administration APIs
/// </summary>
[RequireAdmin]
[ApiController]
[Route("api/[controller]")]
[Produces(MediaTypeNames.Application.Json)]
[ProducesResponseType(typeof(RequestResponse), StatusCodes.Status401Unauthorized)]
[ProducesResponseType(typeof(RequestResponse), StatusCodes.Status403Forbidden)]
public class AdminController(
    UserManager<UserInfo> userManager,
    AppDbContext context,
    ILogger<AdminController> logger,
    IBlobRepository blobService,
    ILogRepository logRepository,
    IConfigService configService,
    IServiceProvider serviceProvider,
    IStringLocalizer<Program> localizer) : ControllerBase
{
    /// <summary>
    /// Get configuration
    /// </summary>
    /// <remarks>
    /// Use this API to get global settings, requires Admin permission
    /// </remarks>
    /// <response code="200">Global configuration</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpGet("Config")]
    [ProducesResponseType(typeof(ConfigEditModel), StatusCodes.Status200OK)]
    public IActionResult GetConfigs()
    {
        // always reload, ensure latest
        configService.ReloadConfig();

        ConfigEditModel config = new()
        {
            AccountPolicy = serviceProvider.GetRequiredService<IOptionsSnapshot<AccountPolicy>>().Value,
            GlobalConfig = serviceProvider.GetRequiredService<IOptionsSnapshot<GlobalConfig>>().Value
        };

        return Ok(config);
    }

    /// <summary>
    /// Change configuration
    /// </summary>
    /// <remarks>
    /// Use this API to change global settings, requires Admin permission
    /// </remarks>
    /// <response code="200">Update successful</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpPut("Config")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<IActionResult> UpdateConfigs([FromBody] ConfigEditModel model, CancellationToken token)
    {
        // handle api encryption config
        var global = serviceProvider.GetRequiredService<IOptionsSnapshot<GlobalConfig>>().Value;
        if (!global.ApiEncryption && model.GlobalConfig?.ApiEncryption is true)
            await configService.UpdateApiEncryptionKey(token);

        // save all config properties
        foreach (var prop in typeof(ConfigEditModel).GetProperties())
        {
            var value = prop.GetValue(model);

            if (value is null)
                continue;

            await configService.SaveConfig(prop.PropertyType, value, token);
        }

        return Ok();
    }

    /// <summary>
    /// Change platform Logo
    /// </summary>
    /// <remarks>
    /// Use this API to change the platform Logo, requires Admin permission
    /// </remarks>
    /// <response code="200">Update successful</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpPost("Config/Logo")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<IActionResult> UpdateLogo(IFormFile file, CancellationToken token)
    {
        switch (file.Length)
        {
            case 0:
                return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.File_SizeZero)]));
            case > 3 * 1024 * 1024:
                return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.File_SizeTooLarge)]));
        }

        if (!await DeleteCurrentLogo(token))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Admin_LogoUpdateFailed)]));

        var logo = await blobService.CreateOrUpdateImage(file, "logo", 640, token);
        if (logo is null)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Admin_LogoUpdateFailed)]));

        var favicon = await blobService.CreateOrUpdateImage(file, "favicon", 256, token);
        if (favicon is null)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Admin_LogoUpdateFailed)]));

        HashSet<Config> configSet =
        [
            new($"{nameof(GlobalConfig)}:{nameof(GlobalConfig.LogoHash)}", logo.Hash, [CacheKey.ClientConfig]),
            new($"{nameof(GlobalConfig)}:{nameof(GlobalConfig.FaviconHash)}", favicon.Hash, [CacheKey.Favicon])
        ];

        await configService.SaveConfigSet(configSet, token);

        return Ok();
    }

    /// <summary>
    /// Reset platform Logo
    /// </summary>
    /// <remarks>
    /// Use this API to reset the platform Logo, requires Admin permission
    /// </remarks>
    /// <response code="200">Updated successfully</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpDelete("Config/Logo")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    public async Task<IActionResult> ResetLogo(CancellationToken token)
    {
        if (!await DeleteCurrentLogo(token))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Admin_LogoUpdateFailed)]));

        HashSet<Config> configSet =
        [
            new($"{nameof(GlobalConfig)}:{nameof(GlobalConfig.LogoHash)}", string.Empty, [CacheKey.ClientConfig]),
            new($"{nameof(GlobalConfig)}:{nameof(GlobalConfig.FaviconHash)}", string.Empty, [CacheKey.Favicon])
        ];

        await configService.SaveConfigSet(configSet, token);

        return Ok();
    }

    private async Task<bool> DeleteCurrentLogo(CancellationToken token)
    {
        var globalConfig = serviceProvider.GetRequiredService<IOptionsSnapshot<GlobalConfig>>().Value;

        return await DeleteByHash(globalConfig.LogoHash, token) &&
               await DeleteByHash(globalConfig.FaviconHash, token);
    }

    private async Task<bool> DeleteByHash(string? hash, CancellationToken token)
    {
        if (hash is not null && Codec.FileHashRegex().IsMatch(hash))
            return await blobService.DeleteBlobByHash(hash, token) switch
            {
                TaskStatus.Success or TaskStatus.NotFound => true,
                _ => false
            };

        return true;
    }

    /// <summary>
    /// Get all users
    /// </summary>
    /// <remarks>
    /// Use this API to get all users, requires Admin permission
    /// </remarks>
    /// <response code="200">User list</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpGet("Users")]
    [ProducesResponseType(typeof(ArrayResponse<UserInfoModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Users([FromQuery][Range(0, 500)] int count = 100, [FromQuery] int skip = 0,
        [FromQuery] string? keyword = null, [FromQuery] Guid? departmentId = null,
        [FromQuery] bool includeChildren = true, [FromQuery] bool unassigned = false,
        [FromQuery] bool? active = null, CancellationToken token = default)
    {
        if (unassigned && departmentId.HasValue)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Model_ValidationFailed)]));

        var query = userManager.Users.AsNoTracking();

        if (unassigned)
            query = query.Where(u => u.PrimaryDepartmentId == null);

        if (departmentId.HasValue)
        {
            var departments = await context.Departments.AsNoTracking().ToArrayAsync(token);
            if (departments.All(d => d.Id != departmentId.Value))
                return NotFound(new RequestResponse(localizer[nameof(Resources.Program.Department_NotFound)],
                    StatusCodes.Status404NotFound));

            var departmentIds = includeChildren
                ? DepartmentHierarchy.GetSelfAndDescendants(departmentId.Value, departments).ToArray()
                : [departmentId.Value];
            query = query.Where(u => u.PrimaryDepartmentId.HasValue &&
                                     departmentIds.Contains(u.PrimaryDepartmentId.Value));
        }

        if (!string.IsNullOrWhiteSpace(keyword))
        {
            var loweredKeyword = keyword.Trim().ToLower();
            query = query.Where(u =>
                u.UserName!.ToLower().Contains(loweredKeyword) ||
                u.Email!.ToLower().Contains(loweredKeyword) ||
                u.PhoneNumber!.ToLower().Contains(loweredKeyword) ||
                u.Id.ToString().ToLower().Contains(loweredKeyword) ||
                u.RealName.ToLower().Contains(loweredKeyword) ||
                u.Position.ToLower().Contains(loweredKeyword));
        }

        if (active.HasValue)
            query = query.Where(u => (u.EmailConfirmed && !u.IsDisabled) == active.Value);

        var total = await query.CountAsync(token);
        var users = await query.OrderBy(u => u.Id).Skip(skip).Take(count).ToArrayAsync(token);
        return Ok(users.Select(UserInfoModel.FromUserInfo).ToResponse(total));
    }

    /// <summary>
    /// Add users in batch
    /// </summary>
    /// <remarks>
    /// Use this API to add users in batch, requires Admin permission
    /// </remarks>
    /// <response code="200">Successfully added</response>
    /// <response code="400">User validation failed</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpPost("Users")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> AddUsers([FromBody] UserCreateModel[] model, CancellationToken token = default)
    {
        if (model.Length == 0)
            return Ok();

        if (model.Any(user => Account.Models.UserInfo.IsReservedUserName(user.UserName)))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Account_ReservedUserName)]));

        var departmentIds = model.Where(m => m.PrimaryDepartmentId.HasValue)
            .Select(m => m.PrimaryDepartmentId!.Value).Distinct().ToArray();
        var existingDepartments = await context.Departments.CountAsync(d => departmentIds.Contains(d.Id), token);
        if (existingDepartments != departmentIds.Length)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_RelationNotFound)]));

        var currentUser = await userManager.GetUserAsync(User);
        await using var trans = await context.Database.BeginTransactionAsync(token);

        try
        {
            var users = new List<UserInfo>(model.Length);
            foreach (var user in model)
            {
                var userInfo = user.ToUserInfo();
                var result = await userManager.CreateAsync(userInfo, user.Password);

                if (!result.Succeeded)
                {
                    await trans.RollbackAsync(token);
                    return HandleIdentityError(result.Errors);
                }

                users.Add(userInfo);
            }

            await trans.CommitAsync(token);

            logger.Log(StaticLocalizer[nameof(Resources.Program.Admin_UserBatchAdded), users.Count],
                currentUser, TaskStatus.Success);

            return Ok();
        }
        catch
        {
            await trans.RollbackAsync(token);
            throw;
        }
    }

    /// <summary>
    /// Search users
    /// </summary>
    /// <remarks>
    /// Requires Admin permission. Omit the hint to get the first 30 users.
    /// </remarks>
    /// <response code="200">User list</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpPost("Users/Search")]
    [ProducesResponseType(typeof(ArrayResponse<UserInfoModel>), StatusCodes.Status200OK)]
    public async Task<IActionResult> SearchUsers([FromQuery] string? hint, CancellationToken token = default)
    {
        var query = userManager.Users.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(hint))
        {
            var loweredHint = hint.Trim().ToLower();
            query = query.Where(item =>
                item.UserName!.ToLower().Contains(loweredHint) ||
                item.Email!.ToLower().Contains(loweredHint) ||
                item.PhoneNumber!.ToLower().Contains(loweredHint) ||
                item.Id.ToString().ToLower().Contains(loweredHint) ||
                item.RealName.ToLower().Contains(loweredHint) ||
                item.Position.ToLower().Contains(loweredHint));
        }

        var data = await query.OrderBy(e => e.Id).Take(30).ToArrayAsync(token);

        return Ok(data.Select(UserInfoModel.FromUserInfo).ToResponse());
    }

    /// <summary>
    /// Modify user information
    /// </summary>
    /// <remarks>
    /// Use this API to modify user information, requires Admin permission
    /// </remarks>
    /// <response code="200">Successfully updated</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    /// <response code="404">User not found</response>
    [HttpPut("Users/{userid}")]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UpdateUserInfo(string userid, [FromBody] AdminUserInfoModel model,
        CancellationToken token = default)
    {
        var user = await userManager.FindByIdAsync(userid);

        if (user is null)
            return NotFound(new RequestResponse(localizer[nameof(Resources.Program.Admin_UserNotFound)],
                StatusCodes.Status404NotFound));

        if (user.ChangesBuiltInIdentity(model.UserName, model.RealName) ||
            user.IsBuiltInAdministrator && (model.Active is false || model.Role.HasValue && model.Role != user.Role))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Account_BuiltInAdministratorProtected)]));

        var currentUser = (await userManager.GetUserAsync(User))!;
        // Changing the recovery address would let another administrator sign in as the binding owner.
        if (user.IsBuiltInAdministrator && currentUser.Id != user.Id && model.Email is not null && model.Email != user.Email)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Account_BuiltInAdministratorProtected)]));

        if (currentUser.Id == user.Id && model.Role.HasValue && model.Role.Value != user.Role)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Admin_SelfRoleChangeNotAllowed)]));

        if (currentUser.Id == user.Id && model.Active is false)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Admin_SelfDeactivationNotAllowed)]));

        if (model.PrimaryDepartmentIdSet && model.PrimaryDepartmentId.HasValue &&
            !await context.Departments.AnyAsync(d => d.Id == model.PrimaryDepartmentId.Value, token))
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Department_RelationNotFound)]));

        if (model.UserName is not null && model.UserName != user.UserName)
        {
            if (Account.Models.UserInfo.IsReservedUserName(model.UserName))
                return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Account_ReservedUserName)]));

            var result = await userManager.SetUserNameAsync(user, model.UserName);

            if (!result.Succeeded)
                return HandleIdentityError(result.Errors);
        }

        if (model.Email is not null && model.Email != user.Email)
        {
            var result = await userManager.SetEmailAsync(user, model.Email);

            if (!result.Succeeded)
                return HandleIdentityError(result.Errors);
        }

        user.UpdateUserInfo(model);
        var updateResult = await userManager.UpdateAsync(user);
        if (!updateResult.Succeeded)
            return HandleIdentityError(updateResult.Errors);

        return Ok();
    }

    /// <summary>
    /// Reset user password
    /// </summary>
    /// <remarks>
    /// Use this API to reset user password, requires Admin permission
    /// </remarks>
    /// <response code="200">Successfully retrieved</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    /// <response code="404">User not found</response>
    [HttpDelete("Users/{userid:guid}/Password")]
    [ProducesResponseType(typeof(string), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ResetPassword(string userid)
    {
        var user = await userManager.FindByIdAsync(userid);

        if (user is null)
            return NotFound(new RequestResponse(localizer[nameof(Resources.Program.Admin_UserNotFound)],
                StatusCodes.Status404NotFound));

        if (user.IsBuiltInAdministrator && userManager.GetUserId(User) != user.Id.ToString())
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Account_BuiltInAdministratorProtected)]));

        var pwd = Codec.RandomPassword(16);
        var code = await userManager.GeneratePasswordResetTokenAsync(user);
        await userManager.ResetPasswordAsync(user, code, pwd);

        return Ok(pwd);
    }

    /// <summary>
    /// Delete user
    /// </summary>
    /// <remarks>
    /// Use this API to delete user, requires Admin permission
    /// </remarks>
    /// <response code="200">Successfully retrieved</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    /// <response code="404">User not found</response>
    [HttpDelete("Users/{userid:guid}")]
    [ProducesResponseType(typeof(string), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteUser(Guid userid, CancellationToken token = default)
    {
        var user = await userManager.GetUserAsync(User);

        if (user!.Id == userid)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Admin_SelfDeletionNotAllowed)]));

        user = await userManager.FindByIdAsync(userid.ToString());

        if (user is null)
            return NotFound(new RequestResponse(localizer[nameof(Resources.Program.Admin_UserNotFound)],
                StatusCodes.Status404NotFound));

        if (user.IsBuiltInAdministrator)
            return BadRequest(new RequestResponse(localizer[nameof(Resources.Program.Account_BuiltInAdministratorProtected)]));

        if (await context.MarketingPlans.AnyAsync(p => p.UserId == userid, token))
            return Conflict(new RequestResponse("用户有市场计划，需保留计划和完结记录，请改为停用账号。", StatusCodes.Status409Conflict));

        if (await context.PerformanceGroups.AnyAsync(g => g.LeaderId == userid || g.MemberIds.Contains(userid) || g.ReviewerIds.Contains(userid), token) ||
            await context.PerformanceCycles.AnyAsync(c => c.MemberIds.Contains(userid), token))
            return Conflict(new RequestResponse("用户已关联绩效组或月度考核，请改为停用账号。", StatusCodes.Status409Conflict));

        var ledDepartments = await context.Departments.Where(d => d.LeaderId == userid).ToArrayAsync(token);
        foreach (var department in ledDepartments)
        {
            department.LeaderId = null;
            department.UpdatedAtUtc = DateTimeOffset.UtcNow;
        }

        var result = await userManager.DeleteAsync(user);
        if (!result.Succeeded)
            return HandleIdentityError(result.Errors);

        return Ok();
    }

    /// <summary>
    /// Get user information
    /// </summary>
    /// <remarks>
    /// Use this API to get user information, requires Admin permission
    /// </remarks>
    /// <response code="200">User object</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpGet("Users/{userid:guid}")]
    [ProducesResponseType(typeof(ProfileUserInfoModel), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(RequestResponse), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> UserInfo(string userid)
    {
        var user = await userManager.FindByIdAsync(userid);

        if (user is null)
            return NotFound(new RequestResponse(localizer[nameof(Resources.Program.Admin_UserNotFound)],
                StatusCodes.Status404NotFound));

        return Ok(ProfileUserInfoModel.FromUserInfo(user));
    }

    /// <summary>
    /// Get all logs
    /// </summary>
    /// <remarks>
    /// Use this API to get all logs, requires Admin permission
    /// </remarks>
    /// <response code="200">Log list</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpGet("Logs")]
    [ProducesResponseType(typeof(LogMessageModel[]), StatusCodes.Status200OK)]
    public async Task<IActionResult> Logs([FromQuery] string? level = "All",
        [FromQuery][Range(0, 1000)] int count = 50,
        [FromQuery] int skip = 0, CancellationToken token = default) =>
        Ok(await logRepository.GetLogs(skip, count, level, token));

    /// <summary>
    /// Get all files
    /// </summary>
    /// <remarks>
    /// Use this API to get all files, requires Admin permission
    /// </remarks>
    /// <response code="200">File list</response>
    /// <response code="401">Unauthorized user</response>
    /// <response code="403">Forbidden</response>
    [HttpGet("Files")]
    [ProducesResponseType(typeof(ArrayResponse<LocalFile>), StatusCodes.Status200OK)]
    public async Task<IActionResult> Files([FromQuery][Range(0, 500)] int count = 50, [FromQuery] int skip = 0,
        CancellationToken token = default) =>
        Ok(new ArrayResponse<LocalFile>(await blobService.GetBlobs(count, skip, token)));

    private IActionResult HandleIdentityError(IEnumerable<IdentityError> errors) =>
        BadRequest(new RequestResponse(errors.FirstOrDefault()?.Description ??
                                       localizer[nameof(Resources.Program.Identity_UnknownError)]));
}
