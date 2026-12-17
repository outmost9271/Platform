using System.ComponentModel.DataAnnotations;
using Platform.Web.Features.Account.Models;

namespace Platform.Web.Features.Admin.Models;

/// <summary>
/// Batch user creation (Admin)
/// </summary>
public class UserCreateModel
{
    /// <summary>
    /// Username
    /// </summary>
    [Required(ErrorMessageResourceName = nameof(Resources.Program.Model_UserNameRequired),
        ErrorMessageResourceType = typeof(Resources.Program))]
    [MinLength(Limits.MinUserNameLength, ErrorMessageResourceName = nameof(Resources.Program.Model_UserNameTooShort),
        ErrorMessageResourceType = typeof(Resources.Program))]
    [MaxLength(Limits.MaxUserNameLength, ErrorMessageResourceName = nameof(Resources.Program.Model_UserNameTooLong),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string UserName { get; set; } = string.Empty;

    /// <summary>
    /// Password
    /// </summary>
    [Required(ErrorMessageResourceName = nameof(Resources.Program.Model_PasswordRequired),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string Password { get; set; } = string.Empty;

    /// <summary>
    /// Email
    /// </summary>
    [Required(ErrorMessageResourceName = nameof(Resources.Program.Model_EmailRequired),
        ErrorMessageResourceType = typeof(Resources.Program))]
    [EmailAddress(ErrorMessageResourceName = nameof(Resources.Program.Model_EmailMalformed),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string Email { get; set; } = string.Empty;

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
    /// Contact phone number
    /// </summary>
    [Phone(ErrorMessageResourceName = nameof(Resources.Program.Model_MalformedPhoneNumber),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string? Phone
    {
        get;
        set => field = string.IsNullOrWhiteSpace(value) ? null : value.Trim();
    }

    /// <summary>
    /// Primary department ID. Null means unassigned.
    /// </summary>
    public Guid? PrimaryDepartmentId { get; set; }

    /// <summary>
    /// Initial account type.
    /// </summary>
    [EnumDataType(typeof(Role))]
    public Role Role { get; set; } = Role.User;

    /// <summary>
    /// Whether the account is activated immediately. Defaults to true.
    /// </summary>
    public bool Active { get; set; } = true;

    internal UserInfo ToUserInfo() =>
        new()
        {
            Email = Email,
            UserName = UserName,
            RealName = RealName ?? "",
            Position = Position ?? "",
            PrimaryDepartmentId = PrimaryDepartmentId,
            PhoneNumber = Phone,
            Role = Role,
            EmailConfirmed = Active,
            IsDisabled = !Active,
            RegisterTimeUtc = DateTimeOffset.UtcNow
        };
}
