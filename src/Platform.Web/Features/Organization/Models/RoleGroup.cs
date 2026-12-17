namespace Platform.Web.Features.Organization.Models;

public sealed class RoleGroup
{
    public static readonly Guid RootId = new("00000000-0000-0000-0000-000000000002");
    public Guid Id { get; set; } = Guid.CreateVersion7();
    public Guid? ParentId { get; set; }
    public string Name { get; set; } = string.Empty;
}

public sealed class UserRoleGroupGrant
{
    public Guid UserId { get; set; }
    public Guid GroupId { get; set; }
}
