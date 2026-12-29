using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Platform.Web.Features.ATrust;
using Xunit;

namespace Platform.UnitTests.UnitTests;

public sealed class ATrustClientTests
{
    private const string Root = "https://sso.invalid:8443";
    private const string Success = """
        {"code":0,"traceId":"not-a-session","data":{"name":"test-user","userDirectoryName":"测试目录",
        "authMethod":"test-method","status":1,"password":{"ignored":true}}}
        """;

    [Fact]
    public void Authorize_EncodesTheEntireCallbackOnce()
    {
        using var http = new HttpClient(new Stub(_ => throw new InvalidOperationException()));
        var callback = new Uri("https://app.invalid/signin?to=%2Fhome&lang=zh");
        var uri = Client(http).Authorize(callback, "state+/=&");

        Assert.Equal(Root + "/passport/v1/public/auth2ssoLogin?redirectUrl=" +
            "https%3A%2F%2Fapp.invalid%2Fsignin%3Fto%3D%252Fhome%26lang%3Dzh" +
            "&appid=unit%2Btest&responseType=code&state=state%2B%2F%3D%26", uri.AbsoluteUri);
    }

    [Fact]
    public void Authorize_RejectsInsecureCallbacksAndEmptyState()
    {
        using var http = new HttpClient(new Stub(_ => throw new InvalidOperationException()));
        var client = Client(http);
        Assert.Throws<ArgumentException>(() => client.Authorize(new Uri("http://app.invalid/signin"), "state"));
        Assert.Throws<ArgumentException>(() => client.Authorize(new Uri("https://app.invalid/signin"), ""));
    }

    [Theory]
    [InlineData("http://sso.invalid/")]
    [InlineData("https://user@sso.invalid/")]
    [InlineData("https://sso.invalid/path")]
    [InlineData("https://sso.invalid/path/..")]
    [InlineData("https://sso.invalid/?key=value")]
    [InlineData("https://sso.invalid/#fragment")]
    [InlineData("/relative")]
    public void Constructor_RejectsAnythingButAnHttpsRoot(string endpoint)
    {
        using var http = new HttpClient(new Stub(_ => throw new InvalidOperationException()));
        Assert.Throws<ArgumentException>(() =>
            new ATrustClient(http, new Uri(endpoint, UriKind.RelativeOrAbsolute), "unit", "fake-key"));
    }

    [Fact]
    public async Task Exchange_SignsRawUtf8ValuesAndSendsOneEscapedGet()
    {
        var sent = new List<(HttpMethod Method, string? Url, bool HasBody, string Agent, string Accept, string Signature)>();
        using var http = new HttpClient(new Stub(request =>
        {
            sent.Add((request.Method, request.RequestUri?.AbsoluteUri, request.Content != null,
                request.Headers.UserAgent.ToString(), request.Headers.Accept.ToString(), request.Headers.GetValues("X-SDP-Signature").Single()));
            return Json("""
                {"code":0,"data":{"name":"Example","userDirectoryName":"测试目录","userDirectoryType":"LDAP",
                "authMethod":"custom","externalId":"ext-7","status":1}}
                """);
        })) { BaseAddress = new Uri("https://unused.invalid/") };

        var identity = await Client(http).ExchangeAsync("码+/?&=", TestContext.Current.CancellationToken);

        var actual = Assert.Single(sent);
        Assert.Equal(HttpMethod.Get, actual.Method);
        Assert.Equal(Root + "/passport/v1/user/getUserInfoByCode?appid=unit%2Btest&code=%E7%A0%81%2B%2F%3F%26%3D",
            actual.Url);
        Assert.False(actual.HasBody);
        Assert.Equal("Platform-ATrust/1.0", actual.Agent);
        Assert.Equal("application/json", actual.Accept);
        using var mac = new HMACSHA256("fake-密钥"u8.ToArray());
        var expected = mac.ComputeHash("appid=unit+test\ncode=码+/?&="u8.ToArray());
        Assert.Equal(Convert.ToHexStringLower(expected), actual.Signature);
        Assert.Equal(new ATrustIdentity("测试目录", "Example", "custom", "LDAP", "ext-7", 1), identity);
        Assert.Equal(nameof(ATrustIdentity), identity.ToString());
    }

    [Fact]
    public async Task Exchange_LeavesMissingOrNullOptionalFieldsEmptyAndIgnoresTraceAndPassword()
    {
        var identity = await Exchange(Success.Replace("\"status\"", "\"externalId\":null,\"status\""));
        Assert.Equal(new ATrustIdentity("测试目录", "test-user", "test-method", "", "", 1), identity);
    }

    [Theory]
    [InlineData("\"code\":0,", "")]
    [InlineData("\"code\":0", "\"code\":42")]
    [InlineData("\"code\":0", "\"code\":42,\"code\":0")]
    [InlineData("\"data\":", "\"data\":{},\"data\":")]
    [InlineData("\"name\":\"test-user\",", "")]
    [InlineData("\"userDirectoryName\":\"测试目录\",", "")]
    [InlineData("\"authMethod\":\"test-method\",", "")]
    [InlineData("\"status\":1,", "")]
    [InlineData("\"name\":", "\"n\\u0061me\":\"other\",\"name\":")]
    [InlineData("\"status\":1", "\"Status\":0,\"status\":1")]
    [InlineData("test-user", " user")]
    [InlineData("测试目录", "   ")]
    [InlineData("test-method", "bad\\nmethod")]
    [InlineData("\"test-user\"", "null")]
    [InlineData("\"测试目录\"", "[]")]
    [InlineData("\"test-method\"", "123")]
    [InlineData("\"status\":1", "\"status\":0")]
    [InlineData("\"status\":1", "\"status\":\"1\"")]
    public Task Exchange_RejectsInvalidOrAmbiguousIdentity(string part, string replacement) =>
        Reject(() => Exchange(Success.Replace(part, replacement, StringComparison.Ordinal)));

    [Theory]
    [InlineData("test-user", 129)]
    [InlineData("测试目录", 129)]
    [InlineData("test-method", 65)]
    public Task Exchange_RejectsOverlongFields(string part, int length) =>
        Reject(() => Exchange(Success.Replace(part, new string('x', length), StringComparison.Ordinal)));

    [Fact]
    public async Task Exchange_RejectsRedirectErrorsMalformedAndOversizeContent()
    {
        await Reject(() => Exchange(Success, HttpStatusCode.Redirect));
        await Reject(() => Exchange(Success, HttpStatusCode.Forbidden));
        await Reject(() => Exchange("invalid response containing test-user"));
        using var http = new HttpClient(new Stub(_ =>
        {
            var response = Json(Success + new string(' ', 64 * 1024));
            response.Content.Headers.ContentLength = null;
            return response;
        }));
        await Reject(() => Client(http).ExchangeAsync("fake-code", TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task Exchange_DiagnosticsReportOnlyFixedStagesAndNumericErrors()
    {
        var stages = new List<string>();
        using var http = new HttpClient(new Stub(_ => Json("{\"code\":75591006,\"message\":\"sensitive\"}", HttpStatusCode.Unauthorized)));
        var client = new ATrustClient(http, new Uri(Root), "app", "private", stages.Add);
        await Reject(() => client.ExchangeAsync("private-code", TestContext.Current.CancellationToken));
        Assert.Equal("http:401:json:provider:75591006", Assert.Single(stages));
    }

    [Fact]
    public async Task Exchange_PreservesCallerCancellationWithoutLeakingTheTransportException()
    {
        using var cancellation = CancellationTokenSource.CreateLinkedTokenSource(TestContext.Current.CancellationToken);
        using var http = new HttpClient(new Stub(request =>
        {
            cancellation.Cancel();
            throw new OperationCanceledException(request.RequestUri?.AbsoluteUri);
        }));
        var error = await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            Client(http).ExchangeAsync("fake-code", cancellation.Token));
        Assert.Equal(cancellation.Token, error.CancellationToken);
        Assert.DoesNotContain("fake-code", error.ToString());
    }

    [Fact]
    public async Task Exchange_RejectsLineBreaksBeforeSendingAndSanitizesTransportErrors()
    {
        var calls = 0;
        using var http = new HttpClient(new Stub(request =>
        {
            calls++;
            throw new HttpRequestException($"{request.RequestUri} fake-密钥 test-user");
        }));
        var client = Client(http);
        await Reject(() => client.ExchangeAsync("fake\ncode=other", TestContext.Current.CancellationToken));
        Assert.Equal(0, calls);
        await Reject(() => client.ExchangeAsync("fake-code", TestContext.Current.CancellationToken));
        Assert.Equal(1, calls);
    }

    private static ATrustClient Client(HttpClient http) => new(http, new Uri(Root), "unit+test", "fake-密钥");

    private static HttpResponseMessage Json(string body, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

    private static async Task<ATrustIdentity> Exchange(string body, HttpStatusCode status = HttpStatusCode.OK)
    {
        using var http = new HttpClient(new Stub(_ => Json(body, status)));
        return await Client(http).ExchangeAsync("fake-code", TestContext.Current.CancellationToken);
    }

    private static async Task Reject(Func<Task> exchange)
    {
        var error = await Assert.ThrowsAsync<InvalidOperationException>(exchange);
        Assert.Equal("aTrust 身份验证失败。", error.Message);
        Assert.Null(error.InnerException);
    }

    private sealed class Stub(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request,
            CancellationToken cancellationToken) => Task.FromResult(respond(request));
    }
}
