using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Platform.Web.Features.ATrust;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed class ATrustGrantTests
{
    private const string Resource = "联调测试";
    private const long Now = 1_800_000_000_000;
    private static CancellationToken Token => TestContext.Current.CancellationToken;
    private static readonly string Key = GrantSnapshot.Fingerprint("East", "alex");
    private sealed class Clock : TimeProvider
    {
        public long Timestamp { get; set; } = Now;
        public override DateTimeOffset GetUtcNow() => DateTimeOffset.FromUnixTimeMilliseconds(Timestamp);
    }

    private static object User(string kind = "user", int deleted = 0, int status = 1, long from = 0,
        long until = 0, string id = "staff-1") => new
    {
        id, entityType = kind, isDeleted = deleted, authorisedStatus = status,
        serverName = "East", userDirectoryId = "dir-1", name = "alex", effectiveTime = from.ToString(), expireTime = until.ToString()
    };

    private static JsonElement Grants(params object[] rows) => JsonSerializer.SerializeToElement(new
    {
        code = "OK", data = new { count = rows.Length, pageIndex = 1, pageCount = 1, data = rows }
    });

    private sealed class Source : HttpMessageHandler
    {
        public required Func<HttpRequestMessage, Task<HttpResponseMessage>> OnRequest { get; init; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
            OnRequest(request);
    }

    [Fact]
    public async Task RequestIsSignedAndLimitedToOneNamedResourceAndDirectUsers()
    {
        using var http = new HttpClient(new Source
        {
            OnRequest = async request =>
            {
                const string path = "/api/v3/resourceAssign/queryByName";
                Assert.Equal(HttpMethod.Post, request.Method);
                Assert.Equal("https://controller.invalid:4433" + path, request.RequestUri!.AbsoluteUri);
                var bytes = await request.Content!.ReadAsByteArrayAsync(Token);
                var body = Encoding.UTF8.GetString(bytes);
                var payload = JsonSerializer.Deserialize<JsonElement>(body);
                Assert.Equal(Resource, payload.GetProperty("name").GetString());
                Assert.Equal("all", payload.GetProperty("fieldMode").GetString());
                Assert.Equal("user", Assert.Single(payload.GetProperty("entityType").EnumerateArray()).GetString());
                var nonce = request.Headers.GetValues("X-Ca-Nonce").Single();
                Assert.True(Guid.TryParse(nonce, out _));
                Assert.Equal("1800000000", request.Headers.GetValues("X-Ca-TimeStamp").Single());
                Assert.Equal("fixture", request.Headers.GetValues("X-Ca-Key").Single());
                var input = "appId=fixture&appSecret=example&timestamp=1800000000&nonce=" + nonce;
                var expected = HMACSHA256.HashData(Encoding.UTF8.GetBytes(input), Encoding.UTF8.GetBytes(path + "?" + body));
                Assert.Equal(Convert.ToHexStringLower(expected), request.Headers.GetValues("X-Ca-Sign").Single());
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(Grants(User())) };
            }
        });
        var reader = new GrantReader(http, new Uri("https://controller.invalid:4433"), "fixture", "example", Resource);
        var result = await reader.FetchAsync(null, new Clock(), Token);
        Assert.NotNull(result.Lookup(Resource, Key, Now));
    }

    [Fact]
    public void NeverAcceptInheritedDeletedPendingExpiredOrAmbiguousGrants()
    {
        foreach (var invalid in new[] { User("group"), User("band"), User(deleted: 1), User(status: 3),
                     User(from: Now + 1), User(status: 2, until: Now), User(status: 2), User(status: 0) })
            Assert.Empty(GrantSnapshot.Parse(Grants(invalid), Resource, Now, Now, null).Users);
        Assert.Throws<InvalidDataException>(() => GrantSnapshot.Parse(Grants(User(), User()), Resource, Now, Now, null));
        var partial = JsonSerializer.SerializeToElement(new { code = "OK", data = new { count = 2, pageCount = 2, pageIndex = 1, data = new[] { User() } } });
        Assert.Throws<InvalidDataException>(() => GrantSnapshot.Parse(partial, Resource, Now, Now, null));
        Assert.Throws<InvalidDataException>(() => GrantSnapshot.Parse(Grants(User()), Resource, Now, Now + 15000, null));
    }

    [Fact]
    public void RefreshKeepsRevisionOnlyWhileTheSameGrantIsContinuouslyValid()
    {
        var initial = GrantSnapshot.Parse(Grants(User()), Resource, Now, Now, null);
        var revision = initial.Users[Key].Revision;
        var current = GrantSnapshot.Parse(Grants(User()), Resource, Now + 5000, Now + 5001, initial);
        Assert.Equal(revision, current.Users[Key].Revision);
        var removed = GrantSnapshot.Parse(Grants(), Resource, Now + 6000, Now + 6000, current);
        Assert.Null(removed.Lookup(Resource, Key, Now + 6001));
        var restored = GrantSnapshot.Parse(Grants(User()), Resource, Now + 7000, Now + 7000, removed);
        Assert.NotEqual(revision, restored.Users[Key].Revision);
        Assert.NotEqual(revision, GrantSnapshot.Parse(Grants(User()), Resource, Now + 15000, Now + 15000, initial).Users[Key].Revision);
        Assert.NotEqual(revision, GrantSnapshot.Parse(Grants(User(id: "replacement")), Resource, Now + 1, Now + 1, initial).Users[Key].Revision);
    }

    [Fact]
    public async Task MissingCorruptStaleWrongScopeOrExpiredSnapshotDeniesEvenWithValidLocalBinding()
    {
        var clock = new Clock();
        var path = Path.GetTempFileName();
        var grants = new FileGrants(Resource, path, clock);
        try
        {
            await File.WriteAllTextAsync(path, "{", Token);
            Assert.Null(await grants.RevisionAsync("East", "alex", Token));
            var valid = GrantSnapshot.Parse(Grants(User()), Resource, Now, Now, null);
            await File.WriteAllBytesAsync(path, JsonSerializer.SerializeToUtf8Bytes(valid), Token);
            Assert.Equal(valid.Users[Key].Revision, await grants.RevisionAsync("East", "alex", Token));
            Assert.Null(await grants.RevisionAsync("West", "alex", Token));
            Assert.Null(await grants.RevisionAsync("East", "Alex", Token));
            Assert.Null(await new FileGrants("Other", path, clock).RevisionAsync("East", "alex", Token));
            clock.Timestamp = Now - 1;
            Assert.Null(await grants.RevisionAsync("East", "alex", Token));
            clock.Timestamp = Now + 15000;
            Assert.Null(await grants.RevisionAsync("East", "alex", Token));
            var limited = GrantSnapshot.Parse(Grants(User(status: 2, until: Now + 1000)), Resource, Now, Now, null);
            Assert.NotNull(limited.Lookup(Resource, Key, Now + 999));
            Assert.Null(limited.Lookup(Resource, Key, Now + 1000));
        }
        finally { File.Delete(path); }
        Assert.Null(await grants.RevisionAsync("East", "alex", Token));
    }
}
