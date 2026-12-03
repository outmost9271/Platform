namespace Platform.Web.Models;

public static class Limits
{
    /// <summary>
    /// 个人数据存储最大长度（签名与真实姓名）
    /// </summary>
    public const int MaxUserDataLength = 128;

    /// <summary>
    /// 部门名称最大长度
    /// </summary>
    public const int MaxDepartmentNameLength = 64;

    /// <summary>
    /// 职位最大长度
    /// </summary>
    public const int MaxPositionLength = 64;

    /// <summary>
    /// 用户名最小长度
    /// </summary>
    public const int MinUserNameLength = 3;

    /// <summary>
    /// 用户名最大长度
    /// </summary>
    public const int MaxUserNameLength = 15;

    /// <summary>
    /// 密码最小长度
    /// </summary>
    public const int MinPasswordLength = 6;

    /// <summary>
    /// Maximum passkey display name length
    /// </summary>
    public const int MaxPasskeyNameLength = 100;

    /// <summary>
    /// Maximum serialized WebAuthn credential length
    /// </summary>
    public const int MaxPasskeyCredentialLength = 65536;

    /// <summary>
    /// 文件哈希长度
    /// </summary>
    public const int FileHashLength = 64;

    /// <summary>
    /// 最大标题长度
    /// </summary>
    public const int MaxPostTitleLength = 50;

    /// <summary>
    /// 最大日志等级长度
    /// </summary>
    public const int MaxLogLevelLength = 15;

    /// <summary>
    /// 最大日志记录源长度
    /// </summary>
    public const int MaxLoggerLength = 250;

    /// <summary>
    /// 最大日志状态长度
    /// </summary>
    public const int MaxLogStatusLength = 10;
}
