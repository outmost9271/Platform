using Platform.Web.Middlewares;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Xunit;

namespace Platform.UnitTests.UnitTests.Middlewares;

public class RateLimiterTests
{
    [Fact]
    public void ConfigureRateLimiter_SetsGlobalRejectionBehavior()
    {
        var options = new RateLimiterOptions();
        Platform.Web.Middlewares.RateLimiter.ConfigureRateLimiter(options);

        Assert.Equal(StatusCodes.Status429TooManyRequests, options.RejectionStatusCode);
        Assert.NotNull(options.GlobalLimiter);
        Assert.NotNull(options.OnRejected);
    }
}
