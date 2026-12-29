using System.Text.Json;
using Platform.Web.Features.ATrust;

namespace Platform.ATrustLab;

internal static class GrantSync
{
    private sealed record ReaderOptions(Uri Controller, string ApiId, string ApiSecret, string ResourceName);

    public static async Task RunAsync()
    {
        const string target = LabHost.GrantFile;
        const string staging = target + ".next";
        // One writer for this lab. No positive state may survive restarting the collector.
        File.Delete(target);
        var config = JsonSerializer.Deserialize<ReaderOptions>(await File.ReadAllBytesAsync("/run/secrets/grant-reader.json"))
            ?? throw new InvalidOperationException("缺少授权查询配置。");
        using var http = new HttpClient(new SocketsHttpHandler
        {
            AllowAutoRedirect = false, UseCookies = false, UseProxy = false,
            PooledConnectionLifetime = TimeSpan.FromMinutes(2)
        }) { Timeout = TimeSpan.FromSeconds(4), MaxResponseContentBufferSize = 4 * 1024 * 1024 };
        var reader = new GrantReader(http, config.Controller, config.ApiId, config.ApiSecret, config.ResourceName);
        GrantSnapshot? current = null;
        for (;;)
        {
            try
            {
                current = await reader.FetchAsync(current, TimeProvider.System, CancellationToken.None);
                await File.WriteAllBytesAsync(staging, JsonSerializer.SerializeToUtf8Bytes(current));
                File.Move(staging, target, overwrite: true);
            }
            catch (Exception)
            {
                // No credentials, user list, exception data or response body in the console.
                current = null;
                File.Delete(target);
                Console.Error.WriteLine("无法确认零信任直接授权，已停止放行。");
            }
            await Task.Delay(TimeSpan.FromSeconds(current == null ? 30 : 5));
        }
    }
}
