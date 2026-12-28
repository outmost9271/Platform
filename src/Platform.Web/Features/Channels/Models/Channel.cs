using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Channels.Models;

public sealed class Channel
{
    public const int MaxNameLength = 200;
    public const int MaxScaleLength = 2000;
    public const int MaxVendorsLength = 1000;
    public const int MaxCooperationLength = 2000;

    public static bool IsValidType(string? type) =>
        type is "Core" or "HighValue" or "Standard" or "Unspecified" or "NoValue" or "Other";

    public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(MaxNameLength)] public string FullName { get; set; } = string.Empty;
    [MaxLength(32)] public string ChannelType { get; set; } = string.Empty;
    [MaxLength(MaxScaleLength)] public string? Scale { get; set; }
    [MaxLength(MaxVendorsLength)] public string? MainVendors { get; set; }
    [MaxLength(MaxCooperationLength)] public string? CooperationNeeds { get; set; }
    [MaxLength(MaxCooperationLength)] public string? CooperationOpportunities { get; set; }
    [MaxLength(MaxCooperationLength)] public string? CooperationRecognition { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
