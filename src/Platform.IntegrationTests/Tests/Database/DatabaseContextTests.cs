using Microsoft.Extensions.DependencyInjection;
using Platform.IntegrationTests.Base;
using Platform.Web.Features.Account.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Database;

/// <summary>
/// Tests for database context operations using real PostgresSQL
/// </summary>
[Collection(nameof(IntegrationTestCollection))]
public class DatabaseContextTests(WebApplicationTestFactory factory, ITestOutputHelper output)
{
    [Fact]
    public async Task DbContext_ShouldAllowUserCRUDOperations()
    {
        // Arrange
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var user = new UserInfo
        {
            UserName = TestDataSeeder.RandomName(),
            Email = $"test_{Guid.NewGuid():N}@test.com",
            Role = Role.User,
            EmailConfirmed = true,
            RegisterTimeUtc = DateTimeOffset.UtcNow
        };

        // Act - Create
        dbContext.Users.Add(user);
        await dbContext.SaveChangesAsync(TestContext.Current.CancellationToken);
        output.WriteLine($"Created user with ID: {user.Id}");

        // Act - Read
        var savedUser = await dbContext.Users.FindAsync(new object?[] { user.Id }, TestContext.Current.CancellationToken);

        // Assert
        Assert.NotNull(savedUser);
        Assert.Equal(user.UserName, savedUser.UserName);
        Assert.Equal(user.Email, savedUser.Email);

        // Cleanup
        dbContext.Users.Remove(savedUser);
        await dbContext.SaveChangesAsync(TestContext.Current.CancellationToken);
    }
}
