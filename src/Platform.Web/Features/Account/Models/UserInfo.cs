using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Net;
using Microsoft.AspNetCore.Identity;
using Platform.Web.Features.Admin.Models;
using Platform.Web.Features.Organization.Models;

namespace Platform.Web.Features.Account.Models;

public class UserInfo : IdentityUser<Guid>
{
    internal const string BuiltInAdministratorName = "xiaoshae";
    internal const string BuiltInAdministratorRealName = "小沙鳄Crocodile";
    internal const string BuiltInAdministratorAvatarUrl = "/assets/builtin-admin-avatar.png";

    [NotMapped]
    public bool IsBuiltInAdministrator => IsBuiltInAdministratorName(UserName);

    internal static bool IsBuiltInAdministratorName(string? userName) =>
        string.Equals(userName, BuiltInAdministratorName, StringComparison.OrdinalIgnoreCase);

    internal static bool IsReservedUserName(string userName) =>
        userName.Contains("admin", StringComparison.OrdinalIgnoreCase) || IsBuiltInAdministratorName(userName);

    internal bool ChangesBuiltInIdentity(string? userName, string? realName) =>
        IsBuiltInAdministrator && (userName is not null && userName != UserName ||
                                   realName is not null && realName != RealName);

    /// <summary>
    /// Override Guid to use Ulid
    /// </summary>
    [PersonalData]
    public override Guid Id { get; set; } = Guid.CreateVersion7();

    /// <summary>
    /// User role
    /// </summary>
    [ProtectedPersonalData]
    public Role Role { get; set; } = Role.User;

    /// <summary>
    /// User's recent IP address
    /// </summary>
    public IPAddress IP { get; set; } = IPAddress.Any;

    /// <summary>
    /// User's last sign-in time
    /// </summary>
    public DateTimeOffset LastSignedInUtc { get; set; } = DateTimeOffset.FromUnixTimeSeconds(0);

    /// <summary>
    /// User's last visit time
    /// </summary>
    public DateTimeOffset LastVisitedUtc { get; set; } = DateTimeOffset.FromUnixTimeSeconds(0);

    /// <summary>
    /// User registration time
    /// </summary>
    public DateTimeOffset RegisterTimeUtc { get; set; } = DateTimeOffset.FromUnixTimeSeconds(0);

    /// <summary>
    /// User bio
    /// </summary>
    [MaxLength(Limits.MaxUserDataLength)]
    public string Bio { get; set; } = string.Empty;

    /// <summary>
    /// Real name
    /// </summary>
    [MaxLength(Limits.MaxUserDataLength)]
    [ProtectedPersonalData]
    public string RealName { get; set; } = string.Empty;

    /// <summary>
    /// Position or job title within the primary department.
    /// </summary>
    [MaxLength(Limits.MaxPositionLength)]
    public string Position { get; set; } = string.Empty;

    public bool IsDisabled { get; set; }

    // Null until this account explicitly chooses a project progress layout.
    [MaxLength(10)]
    public string? ProjectStageLayout { get; set; }

    /// <summary>
    /// Primary department ID. Null means the employee is unassigned.
    /// </summary>
    public Guid? PrimaryDepartmentId { get; set; }

    [NotMapped]
    public string? AvatarUrl => IsBuiltInAdministrator
        ? BuiltInAdministratorAvatarUrl
        : AvatarHash is null ? null : $"/assets/{AvatarHash}/avatar";

    /// <summary>
    /// Update user's last visit time and IP address via HTTP request
    /// </summary>
    /// <param name="context"></param>
    public void UpdateByHttpContext(HttpContext context)
    {
        LastVisitedUtc = DateTimeOffset.UtcNow;

        var remoteAddress = context.Connection.RemoteIpAddress;

        if (remoteAddress is null)
            return;

        IP = remoteAddress;
    }

    internal void UpdateUserInfo(AdminUserInfoModel model)
    {
        // use SetUserNameAsync and SetEmailAsync to update UserName and Email
        Bio = model.Bio ?? Bio;
        // Reactivation or restoring the previous role must not revive sessions or pending identity choices.
        if (model.Active is false || model.Role is { } role && role != Role)
            SecurityStamp = Guid.NewGuid().ToString();
        Role = model.Role ?? Role;
        Position = model.Position ?? Position;
        RealName = model.RealName ?? RealName;
        if (model.PhoneSet)
            PhoneNumber = model.Phone;
        if (model.Active is { } active)
        {
            IsDisabled = !active;
            if (active) EmailConfirmed = true; // Admin approval also activates pending registrations.
        }

        if (model.PrimaryDepartmentIdSet)
            PrimaryDepartmentId = model.PrimaryDepartmentId;
    }

    internal void UpdateUserInfo(ProfileUpdateModel model)
    {
        // use SetUserNameAsync to update UserName
        Bio = model.Bio ?? Bio;
        PhoneNumber = model.Phone ?? PhoneNumber;
        RealName = model.RealName ?? RealName;
    }

    #region Db Relationship

    /// <summary>
    /// Avatar hash
    /// </summary>
    [MaxLength(Limits.FileHashLength)]
    public string? AvatarHash { get; set; }

    /// <summary>
    /// Primary department navigation.
    /// </summary>
    public Department? PrimaryDepartment { get; set; }

    #endregion
}
