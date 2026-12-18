using System.Collections.Generic;
using System.Net;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using Platform.Web.Infrastructure.Configuration;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class PlatformDefaultsTests
{
    [Fact]
    public void GlobalConfig_HasExpectedDefaultsWithoutSuffix()
    {
        var config = new GlobalConfig();

        Assert.Equal("YIIXCRM", config.Title);
        Assert.Equal("YIIXCRM 客户管理系统", config.Description);
        Assert.Equal("YIIXCRM", config.Platform);

        config.Title = string.Empty;
        Assert.Equal("YIIXCRM", config.Platform);

        config.Title = "CustomName";
        Assert.Equal("CustomName", config.Platform);
    }

    [Fact]
    public void ForwardingUsesOnlyConfiguredProxyAndNetworkKeys()
    {
        var source = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
        {
            ["KnownIPNetworks:0"] = "192.0.2.0/24",
            ["KnownProxies:0"] = "203.0.113.1",
            ["ForwardLimit"] = "3",
            ["TrustedNetworks:0"] = "198.51.100.0/24",
            ["TrustedProxies:0"] = "203.0.113.2"
        }).Build().Get<ForwardedOptions>();
        var options = new ForwardedHeadersOptions();
        Assert.NotNull(source);
        source.ToForwardedHeadersOptions(options);
        Assert.Equal(3, options.ForwardLimit);
        Assert.Contains(IPNetwork.Parse("192.0.2.0/24"), options.KnownIPNetworks);
        Assert.Contains(IPAddress.Parse("203.0.113.1"), options.KnownProxies);
        Assert.DoesNotContain(IPNetwork.Parse("198.51.100.0/24"), options.KnownIPNetworks);
        Assert.DoesNotContain(IPAddress.Parse("203.0.113.2"), options.KnownProxies);
    }

    [Fact]
    public void ClientConfig_HasExpectedDefaultsAndFaviconResourceExists()
    {
        var config = new ClientConfig();
        Assert.Equal("YIIXCRM", config.Title);

        using var stream = typeof(Web.Program).Assembly.GetManifestResourceStream("Platform.Web.Resources.favicon.webp");
        Assert.NotNull(stream);
        Assert.True(stream.Length > 0);
    }
}
