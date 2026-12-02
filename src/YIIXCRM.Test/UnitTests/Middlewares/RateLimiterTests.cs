using YIIXCRM.Middlewares;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.RateLimiting;
using Xunit;

namespace YIIXCRM.Test.UnitTests.Middlewares;

public class RateLimiterTests
{
    [Fact]
    public void ConfigureRateLimiter_SetsGlobalRejectionBehavior()
    {
        var options = new RateLimiterOptions();
        YIIXCRM.Middlewares.RateLimiter.ConfigureRateLimiter(options);

        Assert.Equal(StatusCodes.Status429TooManyRequests, options.RejectionStatusCode);
        Assert.NotNull(options.GlobalLimiter);
        Assert.NotNull(options.OnRejected);
    }
}
