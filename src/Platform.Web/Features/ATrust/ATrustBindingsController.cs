using System.Security.Claims;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Infrastructure.Logging;
using Platform.Web.Security;

namespace Platform.Web.Features.ATrust;

// When disabled, return 404 before privilege checks, antiforgery or request validation.
[AttributeUsage(AttributeTargets.Class)]
internal sealed class ATrustBindingManagementAttribute : Attribute, IAuthorizationFilter, IOrderedFilter
{
    public int Order => -1;

    internal static bool Enabled(HttpContext context) =>
        !context.FromATrust() &&
        bool.TryParse(context.RequestServices.GetRequiredService<IConfiguration>()["ATrust:ManageBindings"], out var enabled) && enabled;

    public void OnAuthorization(AuthorizationFilterContext context)
    {
        if (!Enabled(context.HttpContext)) context.Result = new NotFoundResult();
    }
}

[ATrustBindingManagement, RequireAdmin, ApiController, AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[Route("api/admin/users/{userId:guid}/atrust-bindings")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[ApiExplorerSettings(IgnoreApi = true)]
public sealed class ATrustBindingsController(AppDbContext db, ILogger<ATrustBindingsController> logger) : ControllerBase
{
    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public sealed record CreateRequest(string? DirectoryName, string? LoginName);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public sealed record StateRequest([property: JsonRequired] bool Enabled, [property: JsonRequired] Guid Revision);

    private static object View(ATrustBinding b) => new { b.Id, b.DirectoryName, b.LoginName, b.Enabled, b.Revision };

    [HttpGet]
    public async Task<IActionResult> List(Guid userId, CancellationToken token)
    {
        var result = await db.Users.AsNoTracking().AsSingleQuery().Where(u => u.Id == userId)
            .Select(u => new
            {
                User = u,
                Bindings = db.ATrustBindings.Where(b => b.UserId == u.Id)
                    .OrderBy(b => b.DirectoryName).ThenBy(b => b.LoginName).ToArray()
            }).SingleOrDefaultAsync(token);
        return TargetError(result?.User) ?? Ok(result!.Bindings.Select(View));
    }

    [HttpPost]
    public async Task<IActionResult> Create(Guid userId, CreateRequest request, CancellationToken token)
    {
        if (Name(request.DirectoryName) is not { } directory || Name(request.LoginName) is not { } login)
            return RequestResponse.Result($"请填写目录全称和零信任登录名，每项最多 {ATrustBinding.MaxNameLength} 个字符且不能包含控制字符。");

        await using var transaction = await db.Database.BeginTransactionAsync(token);
        if (await LockTarget(userId, token) is { } error) return error;
        var binding = new ATrustBinding { UserId = userId, DirectoryName = directory, LoginName = login };
        var inserted = await db.Database.ExecuteSqlAsync($"""
            INSERT INTO "ATrustBindings" ("Id", "UserId", "DirectoryName", "LoginName", "Enabled", "Revision")
            VALUES ({binding.Id}, {userId}, {directory}, {login}, {binding.Enabled}, {binding.Revision})
            ON CONFLICT ("UserId", "DirectoryName", "LoginName") DO NOTHING
            """, token);
        if (inserted == 0) return RequestResponse.Result("该用户已绑定此零信任身份。", 409);
        await transaction.CommitAsync(token);
        Audit(binding, "新增");
        return Ok(View(binding));
    }

    [HttpPut("{bindingId:guid}")]
    public Task<IActionResult> Update(Guid userId, Guid bindingId, StateRequest request, CancellationToken token) =>
        Change(userId, bindingId, request.Revision, request.Enabled, token);

    [HttpDelete("{bindingId:guid}")]
    public Task<IActionResult> Delete(Guid userId, Guid bindingId, [FromQuery] Guid revision, CancellationToken token) =>
        Change(userId, bindingId, revision, null, token);

    private async Task<IActionResult> Change(Guid userId, Guid bindingId, Guid revision, bool? enabled, CancellationToken token)
    {
        if (revision == Guid.Empty) return RequestResponse.Result("请提供有效的绑定版本。");
        await using var transaction = await db.Database.BeginTransactionAsync(token);
        if (await LockTarget(userId, token) is { } error) return error;
        var binding = await db.ATrustBindings.SingleOrDefaultAsync(b => b.Id == bindingId && b.UserId == userId, token);
        if (binding is null) return NotFound();
        if (binding.Revision != revision) return Changed();
        if (enabled is null) db.ATrustBindings.Remove(binding);
        else if (!binding.TrySetEnabled(enabled.Value)) return RequestResponse.Result("绑定已处于该状态。", 409);

        try { await db.SaveChangesAsync(token); }
        catch (DbUpdateConcurrencyException) { return Changed(); }
        await transaction.CommitAsync(token);
        Audit(binding, enabled switch { true => "启用", false => "停用", null => "删除" });
        return enabled is null ? NoContent() : Ok(View(binding));
    }

    // Hold the role stable until the write commits, without changing the account or its permissions.
    private async Task<IActionResult?> LockTarget(Guid userId, CancellationToken token) =>
        TargetError(await db.Users.FromSql($"""SELECT * FROM "AspNetUsers" WHERE "Id" = {userId} FOR SHARE""")
            .AsNoTracking().SingleOrDefaultAsync(token));

    private IActionResult? TargetError(UserInfo? user)
    {
        if (user is null) return NotFound();
        if (!ATrustBinding.Supports(user.Role, user.UserName, user.NormalizedUserName))
            return RequestResponse.Result("该账号不支持零信任绑定。");
        if (user.IsBuiltInAdministrator &&
            (!Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var actorId) || actorId != user.Id))
            return RequestResponse.Result("仅限内置管理员本人管理自己的零信任绑定。", 403);
        return null;
    }

    private static string? Name(string? value)
    {
        if (value is null || value.Any(char.IsControl)) return null;
        var name = value.Trim();
        return name.Length > 0 && name.EnumerateRunes().Count() <= ATrustBinding.MaxNameLength ? name : null;
    }

    private static IActionResult Changed() => RequestResponse.Result("绑定已变更，请刷新后重试。", 409);

    private void Audit(ATrustBinding binding, string action) =>
        logger.Log($"{action}零信任绑定 {binding.Id}，用户 {binding.UserId}。", HttpContext, TaskStatus.Success);
}
