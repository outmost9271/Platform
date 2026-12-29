using System;
using System.Collections.Generic;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Unicode;
using System.Threading;
using System.Threading.Tasks;

namespace Platform.Web.Features.ATrust;

public interface IATrustExchange
{
    Uri Authorize(Uri callback, string state);
    Task<ATrustIdentity> ExchangeAsync(string code, CancellationToken cancellationToken);
}

// The caller supplies a dedicated client with redirects, cookies and HTTP logging disabled.
internal sealed class ATrustClient(HttpClient http, Uri endpoint, string appId, string appSecret,
    Action<string>? reportFailure = null) : IATrustExchange
{
    private const int MaxResponseBytes = 64 * 1024;
    private readonly Uri _endpoint = RequireRoot(endpoint);
    private readonly string _appId = RequireText(appId, 256);
    private readonly string _appSecret = RequireText(appSecret, 4096);

    public Uri Authorize(Uri callback, string state)
    {
        if (!IsHttps(callback) || callback.AbsoluteUri.Length > 8192)
            throw new ArgumentException("aTrust 回调地址无效。");

        return new Uri(_endpoint, "/passport/v1/public/auth2ssoLogin" +
            $"?redirectUrl={Uri.EscapeDataString(callback.AbsoluteUri)}&appid={Uri.EscapeDataString(_appId)}" +
            $"&responseType=code&state={Uri.EscapeDataString(RequireText(state, 2048))}");
    }

    public async Task<ATrustIdentity> ExchangeAsync(string code, CancellationToken cancellationToken)
    {
        // Fixed stage names and numeric protocol codes only. Never include the URL or raw response.
        var stage = "code";
        try
        {
            cancellationToken.ThrowIfCancellationRequested();
            RequireText(code, 4096);
            var url = new Uri(_endpoint, "/passport/v1/user/getUserInfoByCode" +
                $"?appid={Uri.EscapeDataString(_appId)}&code={Uri.EscapeDataString(code)}");
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.UserAgent.ParseAdd("Platform-ATrust/1.0");
            request.Headers.Accept.ParseAdd("application/json");
            // Sign the unescaped UTF-8 values separated by one LF, not the URL query.
            var signature = HMACSHA256.HashData(Encoding.UTF8.GetBytes(_appSecret),
                Encoding.UTF8.GetBytes($"appid={_appId}\ncode={code}"));
            request.Headers.Add("X-SDP-Signature", Convert.ToHexStringLower(signature));

            // ResponseHeadersRead stops HttpClient's own timeout at the headers.
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(http.Timeout);
            stage = "transport";
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeout.Token);
            stage = response.StatusCode == HttpStatusCode.OK ? "body" : $"http:{(int)response.StatusCode}";
            await response.Content.LoadIntoBufferAsync(MaxResponseBytes, timeout.Token);
            var bytes = await response.Content.ReadAsByteArrayAsync(timeout.Token);
            if (response.StatusCode != HttpStatusCode.OK)
                stage += bytes.Length == 0 ? ":empty" : response.Content.Headers.ContentType?.MediaType switch
                {
                    "text/html" => ":html",
                    "application/json" => ":json",
                    _ => ":other"
                };
            if (bytes.Length > MaxResponseBytes || !Utf8.IsValid(bytes))
                throw new JsonException();
            using var document = JsonDocument.Parse(bytes);
            if (response.StatusCode != HttpStatusCode.OK)
            {
                if (document.RootElement.TryGetProperty("code", out var errorCode) &&
                    int.TryParse(errorCode.ToString(), out var error)) stage += $":provider:{error}";
                throw new HttpRequestException();
            }
            return ReadIdentity(document.RootElement, step => stage = step);
        }
        catch (Exception)
        {
            // Never propagate a transport URL, response text or an inner exception, even on cancellation.
            cancellationToken.ThrowIfCancellationRequested();
            reportFailure?.Invoke(stage);
            throw new InvalidOperationException("aTrust 身份验证失败。");
        }
    }

    private static ATrustIdentity ReadIdentity(JsonElement root, Action<string> stage)
    {
        stage("envelope");
        RejectAmbiguousKeys(root);
        var result = root.GetProperty("code").GetInt32();
        if (result != 0)
        {
            stage($"provider:{result}");
            throw new JsonException();
        }

        stage("identity");
        var data = root.GetProperty("data");
        RejectAmbiguousKeys(data);
        stage("status");
        var status = data.GetProperty("status").GetInt32();
        if (status != 1)
        {
            stage($"status:{status}");
            throw new JsonException();
        }

        return new ATrustIdentity(
            Field("userDirectoryName", 128), Field("name", 128), Field("authMethod", 64),
            Field("userDirectoryType", 64, optional: true), Field("externalId", 256, optional: true), status);

        string Field(string name, int limit, bool optional = false)
        {
            stage(name);
            var value = data.TryGetProperty(name, out var property) ? property.GetString() : null;
            return optional && string.IsNullOrEmpty(value) ? string.Empty : RequireText(value, limit);
        }
    }

    private static void RejectAmbiguousKeys(JsonElement element)
    {
        // GetProperty alone would silently select the last duplicate. Reject case aliases too.
        var keys = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var property in element.EnumerateObject())
            if (!keys.Add(property.Name))
                throw new JsonException();
    }

    private static string RequireText(string? value, int limit)
    {
        if (string.IsNullOrEmpty(value) || value.Length > limit || value.AsSpan().Trim().Length != value.Length)
            throw new ArgumentException("aTrust 字段无效。");
        foreach (var rune in value.EnumerateRunes())
            if (Rune.IsControl(rune) || rune == Rune.ReplacementChar)
                throw new ArgumentException("aTrust 字段无效。");
        return value;
    }

    private static bool IsHttps(Uri uri) =>
        uri is { IsAbsoluteUri: true } && uri.Scheme == Uri.UriSchemeHttps && uri.IsWellFormedOriginalString() &&
        uri.UserInfo.Length == 0 && uri.Fragment.Length == 0;

    private static Uri RequireRoot(Uri uri)
    {
        if (!IsHttps(uri) || uri.PathAndQuery != "/")
            throw new ArgumentException("aTrust 服务地址无效。");

        // Reject empty userinfo and paths normalized away by Uri (such as /app/..).
        var authority = uri.OriginalString.AsSpan("https://".Length);
        if (authority.EndsWith('/'))
            authority = authority[..^1];
        if (authority.ContainsAny('/', '@'))
            throw new ArgumentException("aTrust 服务地址无效。");
        return uri;
    }
}

public sealed record ATrustIdentity(string DirectoryName, string LoginName, string AuthMethod,
    string DirectoryType, string ExternalId, int Status)
{
    public override string ToString() => nameof(ATrustIdentity);
}
