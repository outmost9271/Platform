using System.Text.Json.Serialization;

namespace Platform.Web.Utils;

/// <summary>
/// User role enumeration
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<Role>))]
public enum Role : byte
{
    /// <summary>
    /// Banned user role
    /// </summary>
    Banned = 0,

    /// <summary>
    /// Regular user role
    /// </summary>
    User = 1,

    /// <summary>
    /// Monitor role, can query submission logs
    /// </summary>
    Monitor = 2,

    /// <summary>
    /// Admin role, can view system logs
    /// </summary>
    Admin = 3
}

/// <summary>
/// Login response status
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<RegisterStatus>))]
public enum RegisterStatus : byte
{
    /// <summary>
    /// Registered successfully and logged in
    /// </summary>
    LoggedIn = 0,

    /// <summary>
    /// Waiting for admin confirmation
    /// </summary>
    AdminConfirmationRequired = 1,

    /// <summary>
    /// Waiting for email confirmation
    /// </summary>
    EmailConfirmationRequired = 2
}

/// <summary>
/// Task execution status
/// </summary>
[JsonConverter(typeof(JsonStringEnumConverter<TaskStatus>))]
public enum TaskStatus : sbyte
{
    /// <summary>
    /// System is unhealthy
    /// </summary>
    Unhealthy = -3,

    /// <summary>
    /// System is in a degraded state
    /// </summary>
    Degraded = -2,

    /// <summary>
    /// Task is in progress
    /// </summary>
    Pending = -1,

    /// <summary>
    /// Task completed successfully
    /// </summary>
    Success = 0,

    /// <summary>
    /// Task execution failed
    /// </summary>
    Failed = 1,

    /// <summary>
    /// Task encountered a duplicate error
    /// </summary>
    Duplicate = 2,

    /// <summary>
    /// Task processing was denied
    /// </summary>
    Denied = 3,

    /// <summary>
    /// Task request not found
    /// </summary>
    NotFound = 4,

    /// <summary>
    /// Task thread is about to exit
    /// </summary>
    Exit = 5
}

/// <summary>
/// Compression format
/// </summary>
public enum CompressionFormat
{
    None,
    GZip,
    Zstd
}
