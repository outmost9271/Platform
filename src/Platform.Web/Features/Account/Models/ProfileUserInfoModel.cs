namespace Platform.Web.Features.Account.Models;

/// <summary>
/// Basic account information
/// </summary>
public class ProfileUserInfoModel
{
    /// <summary>
    /// User ID
    /// </summary>
    public Guid UserId { get; set; }

    /// <summary>
    /// Built-in account type.
    /// </summary>
    public Role Role { get; set; }

    /// <summary>
    /// The business permissions granted to the signed-in standard account.
    /// </summary>
    public string[] Permissions { get; set; } = [];

    /// <summary>
    /// Username
    /// </summary>
    public string? UserName { get; set; }

    /// <summary>
    /// Email
    /// </summary>
    public string? Email { get; set; }

    /// <summary>
    /// Bio
    /// </summary>
    public string? Bio { get; set; }

    /// <summary>
    /// Phone number
    /// </summary>
    public string? Phone { get; set; }

    /// <summary>
    /// Real name
    /// </summary>
    public string? RealName { get; set; }

    /// <summary>
    /// Avatar URL
    /// </summary>
    public string? Avatar { get; set; }

    public bool IsBuiltInAdministrator { get; set; }

    public bool CanManageATrustBindings { get; set; }
    public bool ATrustLogin { get; set; }
    public bool CanSwitchATrust { get; set; }
    public string? ATrustExpiresAt { get; set; }

    internal static ProfileUserInfoModel FromUserInfo(UserInfo user) =>
        new()
        {
            UserId = user.Id,
            Bio = user.Bio,
            Email = user.Email,
            UserName = user.UserName,
            RealName = user.RealName,
            Phone = user.PhoneNumber,
            Avatar = user.AvatarUrl,
            IsBuiltInAdministrator = user.IsBuiltInAdministrator,
            Role = user.Role
        };
}
