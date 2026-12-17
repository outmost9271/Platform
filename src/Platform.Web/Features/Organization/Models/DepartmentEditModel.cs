using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Organization.Models;

/// <summary>
/// Department creation and update payload.
/// </summary>
public class DepartmentEditModel
{
    /// <summary>
    /// Department name.
    /// </summary>
    [Required]
    [MaxLength(Limits.MaxDepartmentNameLength)]
    public string Name { get; set; } = string.Empty;

    /// <summary>
    /// Parent department ID. Null places a regular department under headquarters.
    /// Headquarters itself must have a null parent.
    /// </summary>
    public Guid? ParentId { get; set; }

    /// <summary>
    /// Optional department leader user ID.
    /// </summary>
    public Guid? LeaderId { get; set; }

    /// <summary>
    /// Display order among siblings.
    /// </summary>
    public int SortOrder { get; set; }
}
