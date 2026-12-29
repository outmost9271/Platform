using System.Globalization;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Platform.Web.Features.ATrust;

// A signed-in user is not necessarily entitled to this application. In this lab only
// *direct* user grants count. An empty, incomplete or stale snapshot never grants access.
internal interface IDirectGrants
{
    ValueTask<Guid?> RevisionAsync(string directory, string login, CancellationToken cancellationToken);
}

internal sealed record GrantEntry(string Source, long Until, Guid Revision);
internal sealed record GrantSnapshot(string ResourceName, long ObservedAt, Dictionary<string, GrantEntry> Users)
{
    internal const int MaxAgeMs = 15_000;
    internal const int MaxRows = 5000;
    internal static string Fingerprint(params string[] values) =>
        Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('\0', values))));

    internal GrantEntry? Lookup(string resource, string key, long now)
    {
        if (string.IsNullOrWhiteSpace(resource) || resource != ResourceName || ObservedAt <= 0 ||
            now < ObservedAt || now - ObservedAt >= MaxAgeMs || Users is null || Users.Count > MaxRows ||
            !Users.TryGetValue(key, out var entry) || entry is null || entry.Revision == Guid.Empty || now >= entry.Until)
            return null;
        return entry;
    }

    internal static GrantSnapshot Parse(JsonElement root, string resource, long startedAt, long now, GrantSnapshot? previous)
    {
        if (root.GetProperty("code").GetString() != "OK" || now < startedAt || now - startedAt >= MaxAgeMs)
            throw new InvalidDataException();
        var data = root.GetProperty("data");
        var rows = data.GetProperty("data");
        var count = rows.GetArrayLength();
        var pages = data.GetProperty("pageCount").GetInt32();
        // Never join pages fetched at different times or authorize against a partial result.
        if (count > MaxRows || count != data.GetProperty("count").GetInt32() ||
            data.GetProperty("pageIndex").GetInt32() != 1 || (pages != 1 && !(pages == 0 && count == 0)))
            throw new InvalidDataException();
        var next = new GrantSnapshot(resource, startedAt, new(StringComparer.Ordinal));
        HashSet<string> seen = [];
        foreach (var row in rows.EnumerateArray())
        {
            if (row.GetProperty("entityType").GetString() != "user" || row.GetProperty("isDeleted").GetInt32() != 0)
                continue;
            var key = Fingerprint(Required(row, "serverName"), Required(row, "name"));
            if (!seen.Add(key)) throw new InvalidDataException();
            var from = Timestamp(row, "effectiveTime");
            var end = Timestamp(row, "expireTime");
            var status = row.GetProperty("authorisedStatus").GetInt32();
            if (status is not (1 or 2) || from > now || (end == 0 ? status != 1 : end <= now)) continue;
            var source = Fingerprint(Required(row, "userDirectoryId"), Required(row, "id"),
                from.ToString(CultureInfo.InvariantCulture), end.ToString(CultureInfo.InvariantCulture));
            var old = previous?.Lookup(resource, key, now);
            // Absence, loss of freshness or a changed grant forces a new login, even if
            // the same local binding still exists when the employee is reauthorized.
            var revision = old != null && old.Source == source ? old.Revision : Guid.NewGuid();
            next.Users.Add(key, new GrantEntry(source, end == 0 ? long.MaxValue : end, revision));
        }
        return next;
    }

    private static string Required(JsonElement row, string name)
    {
        var value = row.GetProperty(name).GetString();
        return !string.IsNullOrWhiteSpace(value) && value.Length <= 256 && !value.Any(char.IsControl)
            ? value : throw new InvalidDataException();
    }

    private static long Timestamp(JsonElement row, string name) =>
        long.Parse(Required(row, name), NumberStyles.None, CultureInfo.InvariantCulture);
}

internal sealed class FileGrants(string resourceName, string path, TimeProvider clock) : IDirectGrants
{
    public async ValueTask<Guid?> RevisionAsync(string directory, string login, CancellationToken cancellationToken)
    {
        try
        {
            await using var file = File.OpenRead(path);
            if (file.Length is 0 or > 2_000_000) return null;
            var snapshot = await JsonSerializer.DeserializeAsync<GrantSnapshot>(file, cancellationToken: cancellationToken);
            var key = GrantSnapshot.Fingerprint(directory, login);
            return snapshot?.Lookup(resourceName, key, clock.GetUtcNow().ToUnixTimeMilliseconds())?.Revision;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException)
        {
            return null;
        }
    }
}

// Runs as a separate, non-public process. The lab listener never receives Open API credentials.
// aTrust Open API V3 sections 2.3 and 4.5.5.4: exactly one fixed, read-only operation.
internal sealed class GrantReader(HttpClient http, Uri controller, string apiId, string apiSecret, string resourceName)
{
    private const string Path = "/api/v3/resourceAssign/queryByName";

    internal async Task<GrantSnapshot> FetchAsync(GrantSnapshot? previous, TimeProvider clock, CancellationToken token)
    {
        if (controller.Scheme != Uri.UriSchemeHttps || controller.PathAndQuery != "/" || controller.UserInfo.Length != 0 ||
            controller.Fragment.Length != 0 || string.IsNullOrWhiteSpace(resourceName) || string.IsNullOrWhiteSpace(apiId) ||
            string.IsNullOrWhiteSpace(apiSecret)) throw new InvalidDataException();
        var body = JsonSerializer.Serialize(new
        {
            name = resourceName, fieldMode = "all", sortBy = "default", entityType = new[] { "user" },
            pageIndex = 1, pageSize = GrantSnapshot.MaxRows
        });
        var start = clock.GetUtcNow();
        var seconds = start.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture);
        var nonce = Guid.NewGuid().ToString("D");
        var key = $"appId={apiId}&appSecret={apiSecret}&timestamp={seconds}&nonce={nonce}";
        var signature = HMACSHA256.HashData(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes(Path + "?" + body));
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(controller, Path))
        {
            Content = new StringContent(body, Encoding.UTF8, "application/json")
        };
        request.Headers.UserAgent.ParseAdd("Platform-ATrust-Grants/1.0");
        request.Headers.Add("X-Ca-Key", apiId);
        request.Headers.Add("X-Ca-Nonce", nonce);
        request.Headers.Add("X-Ca-TimeStamp", seconds);
        request.Headers.Add("X-Ca-Sign", Convert.ToHexStringLower(signature));
        using var response = await http.SendAsync(request, token);
        if (response.StatusCode != HttpStatusCode.OK) throw new InvalidDataException();
        using var json = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(token));
        return GrantSnapshot.Parse(json.RootElement, resourceName, start.ToUnixTimeMilliseconds(),
            clock.GetUtcNow().ToUnixTimeMilliseconds(), previous);
    }
}
