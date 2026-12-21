using System.Net;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Platform.Web.Startup;
using Xunit;

namespace Platform.UnitTests.UnitTests.Middlewares;

public class TestClientAllowlistTests
{
    private const string Clients = "192.168.133.1,192.168.133.233,192.0.2.1";

    [Theory]
    [InlineData(Clients, "192.168.133.1", 204)]
    [InlineData(Clients, "192.168.133.233", 204)]
    [InlineData(Clients, "::ffff:192.168.133.233", 204)]
    [InlineData(Clients, "192.0.2.1", 204)]
    [InlineData(Clients, "127.0.0.1", 204)]
    [InlineData(Clients, "::1", 204)]
    [InlineData(Clients, "192.168.133.23", 403)]
    [InlineData(Clients, "::ffff:192.168.133.234", 403)]
    [InlineData(Clients, null, 403)]
    [InlineData(null, "192.168.133.234", 204)]
    public async Task ChecksActualPeerOnlyWhenPolicyIsConfigured(string? policy, string? peer, int expected)
    {
        using var services = new ServiceCollection().BuildServiceProvider();
        var app = new ApplicationBuilder(services);
        app.UseTestClientAllowlist(policy);
        app.Run(context =>
        {
            context.Response.StatusCode = StatusCodes.Status204NoContent;
            return Task.CompletedTask;
        });

        var request = new DefaultHttpContext();
        request.Connection.RemoteIpAddress = peer is null ? null : IPAddress.Parse(peer);
        request.Request.Headers["X-Forwarded-For"] = "192.168.133.1";
        await app.Build()(request);
        Assert.Equal(expected, request.Response.StatusCode);
    }
}
