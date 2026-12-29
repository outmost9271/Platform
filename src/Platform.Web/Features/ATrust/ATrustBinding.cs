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

    public bool TrySetEnabled(bool enabled)
    {
        if (Enabled == enabled) return false;
        Enabled = enabled;
        // Re-enabling a binding must never revive sessions issued before it was disabled.
        Revision = Guid.NewGuid();
        return true;
    }
}
