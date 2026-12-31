using Platform.Web.Features.Account.Models;

namespace Platform.Web.Features.ATrust;

internal sealed class ATrustBinding
{
    internal const int MaxNameLength = 128;

    public Guid Id { get; init; } = Guid.NewGuid();
    public required Guid UserId { get; init; }
    public required string DirectoryName { get; init; }
    public required string LoginName { get; init; }
    public bool Enabled { get; private set; } = true;
    public Guid Revision { get; private set; } = Guid.NewGuid();

    // The reserved name and Identity's unique lookup key must agree. Promotion alone never qualifies.
    internal static bool Supports(Role role, string? userName, string? normalizedUserName) => role switch
    {
        Role.User => !UserInfo.IsBuiltInAdministratorName(userName) && !UserInfo.IsBuiltInAdministratorName(normalizedUserName),
        Role.Admin => UserInfo.IsBuiltInAdministratorName(userName) &&
            normalizedUserName == UserInfo.BuiltInAdministratorName.ToUpperInvariant(),
        _ => false
    };

    public bool TrySetEnabled(bool enabled)
    {
        if (Enabled == enabled) return false;
        Enabled = enabled;
        // Re-enabling a binding must never revive sessions issued before it was disabled.
        Revision = Guid.NewGuid();
        return true;
    }
}
