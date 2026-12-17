using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Organization.Models;

/// <summary>
/// Department list item. The client builds the tree from ParentId.
/// </summary>
public class DepartmentModel
{
    [Required]
    public Guid Id { get; set; }

    [Required]
    public string Name { get; set; } = string.Empty;
    public Guid? ParentId { get; set; }
    public Guid? LeaderId { get; set; }
    public string? LeaderName { get; set; }
    public string? LeaderUserName { get; set; }
    [Required]
    public int SortOrder { get; set; }

    [Required]
    public int MemberCount { get; set; }

    [Required]
    public DateTimeOffset CreatedAtUtc { get; set; }

    [Required]
    public DateTimeOffset UpdatedAtUtc { get; set; }

    internal static DepartmentModel FromDepartment(Department department, int memberCount, string? leaderName, string? leaderUserName) =>
        new()
        {
            Id = department.Id,
            Name = department.Name,
            ParentId = department.ParentId,
            LeaderId = department.LeaderId,
            LeaderName = leaderName,
            LeaderUserName = leaderUserName,
            SortOrder = department.SortOrder,
            MemberCount = memberCount,
            CreatedAtUtc = department.CreatedAtUtc,
            UpdatedAtUtc = department.UpdatedAtUtc
        };
}
