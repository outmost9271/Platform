using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Platform.Web.Features.DirectorySync;

internal sealed partial class FxReader
{
    private const string TokenPath = "/oauth2.0/token";
    private const int MaxAttempts = 3;
    private const int RequestSpacingMs = 260; // Leave a small margin below four starts per second.
    private static readonly JsonDocumentOptions DocumentOptions = new() { AllowDuplicateProperties = false };

    private readonly HttpClient _http = new(new SocketsHttpHandler
    {
        AllowAutoRedirect = false,
        UseCookies = false,
        UseProxy = false,
        PooledConnectionLifetime = TimeSpan.FromMinutes(5)
    })
    {
        BaseAddress = new Uri("https://open.fxiaoke.com"),
        Timeout = TimeSpan.FromSeconds(30),
        MaxResponseContentBufferSize = 32 * 1024 * 1024
    };

    private readonly Credentials? _credentials = LoadCredentials();
    private Session? _session;
    private long _nextRequestAt;

    // Keep secrets out of generated record formatting and out of exception messages.
    private sealed class Credentials
    {
        public required string AppId { get; init; }
        public required string AppSecret { get; init; }
        public required string PermanentCode { get; init; }
        public required string EmployeeId { get; init; }
        public required string Ea { get; init; }
    }

    private sealed class Session(string tenant, string token, string userId, string? corpId, long refreshAt)
    {
        public string Tenant { get; } = tenant;
        public string Token { get; } = token;
        public string UserId { get; } = userId;
        public string? CorpId { get; } = corpId;
        public long RefreshAt { get; } = refreshAt;
    }

    private static Credentials? LoadCredentials()
    {
        try
        {
            using var stream = File.OpenRead("/run/secrets/fxiaoke.json");
            // The worker reads mergeCustomers and intervalHours separately; leave unmapped members alone.
            var settings = JsonSerializer.Deserialize<Credentials>(stream, new JsonSerializerOptions
            {
                PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
                AllowDuplicateProperties = false
            });
            if (settings == null || string.IsNullOrWhiteSpace(settings.AppId) ||
                string.IsNullOrWhiteSpace(settings.AppSecret) || string.IsNullOrWhiteSpace(settings.PermanentCode) ||
                !ValidHeader(settings.EmployeeId) || !ValidHeader(settings.Ea))
                return null;
            return settings;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            return null;
        }
    }

    private static bool ValidHeader(string? value) =>
        !string.IsNullOrEmpty(value) && value.All(c => c is >= '!' and <= '~');

    private async Task<Session> AuthorizeAsync(CancellationToken cancellationToken)
    {
        var settings = _credentials ?? throw new InvalidOperationException("纷享销客未配置或配置无效。");
        var now = Environment.TickCount64;
        if (_session != null && now < _session.RefreshAt)
            return _session;

        using var response = await PostAsync(null, TokenPath, new
        {
            appId = settings.AppId,
            appSecret = settings.AppSecret,
            permanentCode = settings.PermanentCode,
            grantType = "app_secret"
        }, cancellationToken);
        var root = response.RootElement;
        var tenant = Text(root, "ea");
        if (tenant == null || tenant != settings.Ea)
            throw new InvalidOperationException("纷享销客授权企业校验失败。");

        var token = Text(root, "accessToken");
        var expiresIn = Integer(root, "expiresIn");
        if (token == null || !ValidHeader(token) || expiresIn is not > 0)
            throw new InvalidOperationException("纷享销客授权响应无效。");

        var lifetimeMs = Math.Min(expiresIn.Value, 7200) * 1000L;
        var refreshAt = now + lifetimeMs - Math.Min(120_000L, lifetimeMs / 10);
        return _session = new Session(tenant, token, settings.EmployeeId, Text(root, "openUserId"), refreshAt);
    }

    // Only the token endpoint is anonymous. Its attempts use the same clock as all CRM calls.
    private async Task<JsonDocument> PostAsync(string? apiName, string path, object body,
        CancellationToken cancellationToken)
    {
        for (var attempt = 1; ; attempt++)
        {
            if (attempt > 1)
                await Task.Delay(TimeSpan.FromSeconds(1 << (attempt - 2)), cancellationToken);

            var session = path == TokenPath ? null : await AuthorizeAsync(cancellationToken);
            var traceId = Guid.NewGuid();
            var operation = $"纷享销客 {apiName} {path} thirdTraceId={traceId}";
            try
            {
                // Only directory calls also authenticate in the body. Refresh both fields on every attempt.
                if (path is DepartmentListPath or UserListPath)
                {
                    if (session == null || body is not JsonObject fields)
                        throw new InvalidOperationException("纷享销客通讯录请求无效。");
                    fields["corpId"] = RequireOpenId(session.CorpId, "FSCID_");
                    fields["accessToken"] = session.Token;
                }
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{path}?thirdTraceId={traceId}")
                {
                    Content = JsonContent.Create(body)
                };
                if (session != null)
                {
                    request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", session.Token);
                    request.Headers.Add("x-fs-ea", session.Tenant);
                    request.Headers.Add("x-fs-userid", session.UserId);
                }

                long wait;
                while ((wait = _nextRequestAt - Environment.TickCount64) > 0)
                    await Task.Delay(TimeSpan.FromMilliseconds(wait), cancellationToken);
                _nextRequestAt = Environment.TickCount64 + RequestSpacingMs;
                using var response = await _http.SendAsync(request, cancellationToken);
                var status = response.StatusCode;
                if (!response.IsSuccessStatusCode)
                {
                    var rejectedToken = session != null && status == HttpStatusCode.Unauthorized;
                    if (rejectedToken)
                        _session = null;
                    var transient = status is HttpStatusCode.RequestTimeout or HttpStatusCode.TooManyRequests ||
                        (int)status >= 500;
                    if (attempt < MaxAttempts && (rejectedToken || transient))
                        continue;
                    throw new InvalidOperationException($"{operation} HTTP={(int)status}。");
                }

                var bytes = await response.Content.ReadAsByteArrayAsync(cancellationToken);
                var document = JsonDocument.Parse(bytes, DocumentOptions);
                var code = Integer(document.RootElement, "errorCode");
                if (code == 0)
                    return document;
                document.Dispose();
                if (code == null)
                    throw new InvalidOperationException($"{operation} 响应缺少有效状态码。");
                var expired = session != null && code is 20005 or 20016;
                if (expired) _session = null;
                if (attempt == MaxAttempts || !expired && code is not (30004 or 14001))
                    throw new InvalidOperationException($"{operation} errorCode={code}。");
            }
            catch (Exception ex) when (ex is HttpRequestException or IOException or OperationCanceledException)
            {
                cancellationToken.ThrowIfCancellationRequested();
                if (attempt == MaxAttempts)
                    throw new InvalidOperationException($"{operation} 请求失败或超时。");
            }
            catch (Exception ex) when (ex is JsonException or FormatException)
            {
                throw new InvalidOperationException($"{operation} 请求或响应格式无效。");
            }
        }
    }
}
