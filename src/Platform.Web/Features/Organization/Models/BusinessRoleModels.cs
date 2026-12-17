using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.Organization.Models;

public sealed record BusinessRoleModel(Guid Id, string Name, string[] Permissions, Guid? GroupId);

public sealed record RoleAssignmentModel(Guid[] Direct, Guid[] Inherited, Guid[]? Groups = null);

public sealed class BusinessRoleEditModel
{
    [Required, MaxLength(128)]
    public string Name { get; set; } = string.Empty;

    [Required, MaxLength(256)]
    public string[] Permissions { get; set; } = [];

    public Guid? GroupId
    {
        get;
        set
        {
            field = value;
            GroupIdSpecified = true;
        }
    }

    [JsonIgnore]
    public bool GroupIdSpecified { get; private set; }
}
