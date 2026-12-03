using System.ComponentModel.DataAnnotations;

namespace YIIXCRM.Models.Request.Admin;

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
    /// Parent department ID. Null creates a root department.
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
