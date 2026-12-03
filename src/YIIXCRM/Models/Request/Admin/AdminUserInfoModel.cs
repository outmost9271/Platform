using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace YIIXCRM.Models.Request.Admin;

/// <summary>
/// User information modification (Admin)
/// </summary>
public class AdminUserInfoModel
{
    private Guid? _primaryDepartmentId;

    /// <summary>
    /// Username
    /// </summary>
    [MinLength(Limits.MinUserNameLength, ErrorMessageResourceName = nameof(Resources.Program.Model_UserNameTooShort),
        ErrorMessageResourceType = typeof(Resources.Program))]
    [MaxLength(Limits.MaxUserNameLength, ErrorMessageResourceName = nameof(Resources.Program.Model_UserNameTooLong),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string? UserName { get; set; }

    /// <summary>
    /// Email
    /// </summary>
    [EmailAddress(ErrorMessageResourceName = nameof(Resources.Program.Model_EmailMalformed),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string? Email { get; set; }

    /// <summary>
    /// Signature
    /// </summary>
    [MaxLength(Limits.MaxUserDataLength, ErrorMessageResourceName = nameof(Resources.Program.Model_BioTooLong),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string? Bio { get; set; }

    /// <summary>
    /// Phone number
    /// </summary>
    [Phone(ErrorMessageResourceName = nameof(Resources.Program.Model_MalformedPhoneNumber),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string? Phone { get; set; }

    /// <summary>
    /// Real name
    /// </summary>
    [MaxLength(Limits.MaxUserDataLength, ErrorMessageResourceName = nameof(Resources.Program.Model_RealNameTooLong),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string? RealName { get; set; }

    /// <summary>
    /// Position or job title.
    /// </summary>
    [MaxLength(Limits.MaxPositionLength)]
    public string? Position { get; set; }

    /// <summary>
    /// Primary department ID. Sending null explicitly clears the assignment;
    /// omitting this property preserves the current assignment.
    /// </summary>
    public Guid? PrimaryDepartmentId
    {
        get => _primaryDepartmentId;
        set
        {
            _primaryDepartmentId = value;
            PrimaryDepartmentIdSet = true;
        }
    }

    [JsonIgnore]
    public bool PrimaryDepartmentIdSet { get; private set; }

    /// <summary>
    /// Is email confirmed (can log in)
    /// </summary>
    public bool? EmailConfirmed { get; set; }

    /// <summary>
    /// User role
    /// </summary>
    public Role? Role { get; set; }
}
