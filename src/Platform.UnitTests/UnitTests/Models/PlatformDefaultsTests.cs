using Platform.Web.Models.Internal;
using Xunit;

namespace Platform.UnitTests.UnitTests.Models;

public class PlatformDefaultsTests
{
    [Fact]
    public void GlobalConfig_HasExpectedDefaultsWithoutSuffix()
    {
        var config = new GlobalConfig();

        Assert.Equal("YIIXCRM", config.Title);
        Assert.Equal("客户管理系统", config.Slogan);
        Assert.Equal("YIIXCRM 客户管理系统", config.Description);
        Assert.Equal("YIIXCRM", config.Platform);

        config.Title = string.Empty;
        Assert.Equal("YIIXCRM", config.Platform);

        config.Title = "CustomName";
        Assert.Equal("CustomName", config.Platform);
    }

    [Fact]
    public void ClientConfig_HasExpectedDefaultsAndFaviconResourceExists()
    {
        var config = new ClientConfig();
        Assert.Equal("YIIXCRM", config.Title);
        Assert.Equal("客户管理系统", config.Slogan);

        using var stream = typeof(Web.Program).Assembly.GetManifestResourceStream("Platform.Web.Resources.favicon.webp");
        Assert.NotNull(stream);
        Assert.True(stream.Length > 0);
    }
}
