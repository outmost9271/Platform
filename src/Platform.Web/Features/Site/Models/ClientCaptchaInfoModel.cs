using System.Text.Json.Serialization;
using MemoryPack;
using Platform.Web.Infrastructure.Configuration;

namespace Platform.Web.Features.Site.Models;

/// <summary>
/// Client CAPTCHA information
/// </summary>
[MemoryPackable]
public partial class ClientCaptchaInfoModel
{
    [MemoryPackConstructor]
    public ClientCaptchaInfoModel() { }

    public ClientCaptchaInfoModel(CaptchaConfig? config)
    {
        if (config is null)
            return;

        Type = config.Provider;
        SiteKey = config.SiteKey ?? string.Empty;
    }

    /// <summary>
    /// Captcha Provider Type
    /// </summary>
    public CaptchaProvider Type { get; set; } = CaptchaProvider.None;

    /// <summary>
    /// Site Key
    /// </summary>
    public string SiteKey { get; set; } = string.Empty;

    [JsonIgnore]
    public DateTimeOffset UpdateTimeUtc { get; set; } = DateTimeOffset.UtcNow;
}
