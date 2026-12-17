using System.ComponentModel.DataAnnotations;
using Platform.Web.Features.Account.Models;

namespace Platform.Web.Features.Organization.Models;

/// <summary>
/// A department in the organization hierarchy.
/// </summary>
public class Department
{
    internal static readonly Guid HeadquartersId = new("00000000-0000-0000-0000-000000000001");
    internal const string DefaultHeadquartersName = "公司总部";

    /// <summary>
    /// Department ID.
    /// </summary>
    public Guid Id { get; set; } = Guid.CreateVersion7();

    /// <summary>
    /// Department display name.
    /// </summary>
    [MaxLength(Limits.MaxDepartmentNameLength)]
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// Parent department ID. Only the headquarters has no parent.
    /// </summary>
    public Guid? ParentId { get; set; }

    /// <summary>
    /// Parent department navigation.
    /// </summary>
    public Department? Parent { get; set; }

    /// <summary>
    /// Optional department leader. This is a business relation, not a system role.
    /// </summary>
    public Guid? LeaderId { get; set; }

    /// <summary>
    /// Department leader navigation.
    /// </summary>
    public UserInfo? Leader { get; set; }

    /// <summary>
    /// Display order among siblings.
    /// </summary>
    public int SortOrder { get; set; }

    /// <summary>
    /// Creation time.
    /// </summary>
    public DateTimeOffset CreatedAtUtc { get; set; } = DateTimeOffset.UtcNow;

    /// <summary>
    /// Last modification time.
    /// </summary>
    public DateTimeOffset UpdatedAtUtc { get; set; } = DateTimeOffset.UtcNow;
}
