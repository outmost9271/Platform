using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Site.Models;
using Platform.Web.Infrastructure.Cache;
using Platform.Web.Infrastructure.Configuration;
using Platform.Web.Security.Captcha;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

[Collection(nameof(IntegrationTestCollection))]
public class InfoControllerTests(WebApplicationTestFactory factory)
{
    [Fact]
    public async Task ClientConfig_ReturnsNotModifiedForMatchingETag()
    {
        using var client = factory.CreateClient();
        using var first = await client.GetAsync("/api/Config", TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        var etag = first.Headers.ETag;
        Assert.NotNull(etag);

        using var secondRequest = new HttpRequestMessage(HttpMethod.Get, "/api/Config");
        secondRequest.Headers.IfNoneMatch.Add(etag);
        using var second = await client.SendAsync(secondRequest, TestContext.Current.CancellationToken);
        Assert.Equal(HttpStatusCode.NotModified, second.StatusCode);
    }

    [Fact]
    public async Task HashPowChallenge_CanBeVerifiedAndOnlyUsedOnce()
    {
        using var scope = factory.Services.CreateScope();
        var configService = scope.ServiceProvider.GetRequiredService<IConfigService>();
        await configService.SaveConfig(new AccountPolicy { UseCaptcha = true },
            TestContext.Current.CancellationToken);
        var cacheHelper = scope.ServiceProvider.GetRequiredService<CacheHelper>();
        await cacheHelper.RemoveAsync(CacheKey.CaptchaConfig, TestContext.Current.CancellationToken);

        try
        {
            using var client = factory.CreateClient();
            var captchaConfig = await client.GetStringAsync("/api/Captcha",
                TestContext.Current.CancellationToken);
            using var configJson = JsonDocument.Parse(captchaConfig);
            Assert.Equal("HashPow", configJson.RootElement.GetProperty("type").GetString());

            var challenge = await client.GetFromJsonAsync<HashPowChallenge>("/api/Captcha/PowChallenge",
                IntegrationTestClient.JsonOptions, TestContext.Current.CancellationToken);
            Assert.NotNull(challenge);
            Assert.False(string.IsNullOrWhiteSpace(challenge.Id));
            Assert.Equal(8, challenge.Difficulty);

            var distributed = scope.ServiceProvider.GetRequiredService<IDistributedCache>();
            Assert.NotNull(await distributed.GetAsync(CacheKey.HashPow(challenge.Id), TestContext.Current.CancellationToken));
            var difficulty = scope.ServiceProvider.GetRequiredService<IOptions<CaptchaConfig>>().Value.HashPow.Difficulty;
            var challengeBytes = Convert.FromHexString(challenge.Challenge);
            string answer = string.Empty;
            for (uint i = 0; ; i++)
            {
                answer = i.ToString("x16");
                var bytes = challengeBytes.Concat(Convert.FromHexString(answer)).ToArray();
                if (SHA256.HashData(bytes).LeadingZeros() >= difficulty)
                    break;
                Assert.True(i < 1_000_000, "Pow answer should be found within bounded attempts");
            }

            var captcha = scope.ServiceProvider.GetRequiredService<ICaptchaService>();
            Assert.IsType<HashPow>(captcha);
            var model = new LoginModel { Challenge = $"{challenge.Id}:{answer}" };
            var context = new DefaultHttpContext();
            Assert.True(await captcha.VerifyAsync(model, context, TestContext.Current.CancellationToken));
            Assert.Null(await distributed.GetAsync(CacheKey.HashPow(challenge.Id), TestContext.Current.CancellationToken));
            Assert.False(await captcha.VerifyAsync(model, context, TestContext.Current.CancellationToken));
        }
        finally
        {
            await configService.SaveConfig(new AccountPolicy(), TestContext.Current.CancellationToken);
            await cacheHelper.RemoveAsync(CacheKey.CaptchaConfig, TestContext.Current.CancellationToken);
        }

        using var disabledClient = factory.CreateClient();
        var disabledConfig = await disabledClient.GetStringAsync("/api/Captcha", TestContext.Current.CancellationToken);
        using var disabledJson = JsonDocument.Parse(disabledConfig);
        Assert.Equal("None", disabledJson.RootElement.GetProperty("type").GetString());
    }
}
