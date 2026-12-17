using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Platform.Web.Security;
using Xunit;

namespace Platform.UnitTests.UnitTests.Middlewares;

public class RateLimiterTests
{
    [Fact]
    public void ConfigureRateLimiter_SetsGlobalRejectionBehavior()
    {
        var options = new RateLimiterOptions();
        RateLimiter.ConfigureRateLimiter(options);

        Assert.Equal(StatusCodes.Status429TooManyRequests, options.RejectionStatusCode);
        Assert.NotNull(options.GlobalLimiter);
        Assert.NotNull(options.OnRejected);
    }
}
