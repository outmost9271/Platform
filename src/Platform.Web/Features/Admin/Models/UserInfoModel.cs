using System.Net;
using Platform.Web.Features.Account.Models;

namespace Platform.Web.Features.Admin.Models;

/// <summary>
/// User information (Admin)
/// </summary>
public class UserInfoModel
{
    /// <summary>
    /// User ID
    /// </summary>
    public Guid? Id { get; set; }

    /// <summary>
    /// Username
    /// </summary>
    public string? UserName { get; set; }

    /// <summary>
    /// Real name
    /// </summary>
    public string? RealName { get; set; }

    /// <summary>
    /// Position or job title.
    /// </summary>
    public string? Position { get; set; }

    /// <summary>
    /// Contact phone number
    /// </summary>
    public string? Phone { get; set; }

    /// <summary>
    /// Bio
    /// </summary>
    public string? Bio { get; set; }

    /// <summary>
    /// Registration time
    /// </summary>
    public DateTimeOffset RegisterTimeUtc { get; set; }

    /// <summary>
    /// Last visit time
    /// </summary>
    public DateTimeOffset LastVisitedUtc { get; set; }

    /// <summary>
    /// Last visit IP
    /// </summary>
    public IPAddress IP { get; set; } = IPAddress.Any;

    /// <summary>
    /// Email
    /// </summary>
    public string? Email { get; set; }

    /// <summary>
    /// Avatar URL
    /// </summary>
    public string? Avatar { get; set; }

    /// <summary>
    /// Primary department ID. Null means unassigned.
    /// </summary>
    public Guid? PrimaryDepartmentId { get; set; }

    /// <summary>
    /// User role
    /// </summary>
    public Role? Role { get; set; }

    /// <summary>
    /// Whether the email is confirmed
    /// </summary>
    public bool? EmailConfirmed { get; set; }

    public bool Active { get; set; }

    public bool IsBuiltInAdministrator { get; set; }

    internal static UserInfoModel FromUserInfo(UserInfo user) =>
        new()
        {
            Id = user.Id,
            IP = user.IP,
            Bio = user.Bio,
            Role = user.Role,
            Email = user.Email,
            Phone = user.PhoneNumber,
            Avatar = user.AvatarUrl,
            RealName = user.RealName,
            UserName = user.UserName,
            Position = user.Position,
            PrimaryDepartmentId = user.PrimaryDepartmentId,
            LastVisitedUtc = user.LastVisitedUtc,
            RegisterTimeUtc = user.RegisterTimeUtc,
            Active = user.EmailConfirmed && !user.IsDisabled,
            IsBuiltInAdministrator = user.IsBuiltInAdministrator,
            EmailConfirmed = user.EmailConfirmed
        };
}
