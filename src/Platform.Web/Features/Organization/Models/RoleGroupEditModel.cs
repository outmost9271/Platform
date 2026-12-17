using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Organization.Models;

public sealed class RoleGroupEditModel
{
    [Required, MaxLength(128)]
    public string Name { get; set; } = string.Empty;
    public Guid? ParentId { get; set; }
}
