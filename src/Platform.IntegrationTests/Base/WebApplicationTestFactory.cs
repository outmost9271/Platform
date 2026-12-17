using Platform.Web.Infrastructure.Database;
using Platform.Web.Services;
using Platform.Web.Storage;
using Platform.Web.Storage.Interface;
using DotNet.Testcontainers.Builders;
using DotNet.Testcontainers.Containers;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Testcontainers.PostgreSql;
using Xunit;

namespace Platform.IntegrationTests.Base;

/// <summary>
/// Test application factory for integration tests with PostgresSQL test container.
/// Set PLATFORM_INTEGRATION_TEST_MODE=rustfs to use RustFS instead of local storage.
/// </summary>
// ReSharper disable once ClassNeverInstantiated.Global
// ReSharper disable once InconsistentNaming
public class WebApplicationTestFactory : WebApplicationFactory<global::Program>, IAsyncLifetime
{
    private const string TestStorageCredential = "rustfs-test-credential";

    private readonly PostgreSqlContainer _postgresContainer = new PostgreSqlBuilder("postgres:18-alpine")
        .WithDatabase("platform_test")
        .WithUsername("postgres")
        .WithPassword("postgres")
        .WithCleanUp(true)
        .Build();

    private readonly IContainer? _rustfsContainer;
    private readonly bool _useRustfsStorage;

    private string? _connectionString;
    private string? _storageConnectionString;
    private readonly string _testId = Guid.NewGuid().ToString("N")[..8];

    public WebApplicationTestFactory()
    {
        var testMode = Environment.GetEnvironmentVariable("PLATFORM_INTEGRATION_TEST_MODE")?.ToLowerInvariant() ?? "local";
        _useRustfsStorage = testMode == "rustfs";

        Console.WriteLine($@"[WebApplicationTestFactory] Test mode: {testMode}");

        if (_useRustfsStorage)
        {
            Console.WriteLine(@"[WebApplicationTestFactory] Creating RustFS container...");
            _rustfsContainer = new ContainerBuilder("rustfs/rustfs:1.0.1")
                .WithEnvironment("RUSTFS_ACCESS_KEY", TestStorageCredential)
                .WithEnvironment("RUSTFS_SECRET_KEY", TestStorageCredential)
                .WithPortBinding(9000, true)
                .WithWaitStrategy(Wait.ForUnixContainer()
                    .UntilHttpRequestIsSucceeded(request => request.ForPort(9000).ForPath("/health/ready")))
                .WithCleanUp(true)
                .Build();
        }
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        Console.WriteLine(@"[ConfigureWebHost] Starting web host configuration...");

        // Set environment variable to allow file directory creation
        Environment.SetEnvironmentVariable("YES_I_KNOW_FILES_ARE_NOT_PERSISTED_GO_AHEAD_PLEASE", "true");

        builder.UseEnvironment("Development");

        // Set content root to a unique test directory to avoid file conflicts
        var testProjectDir = Path.Combine(Directory.GetCurrentDirectory(), $"test-{_testId}");
        Directory.CreateDirectory(testProjectDir);

        // Copy index.html to test wwwroot so fallback works
        var wwwrootDir = Path.Combine(testProjectDir, "wwwroot");
        Directory.CreateDirectory(wwwrootDir);
        var indexPath = Path.Combine(wwwrootDir, "index.html");
        // Create a dummy index.html for testing
        File.WriteAllText(indexPath, "<!DOCTYPE html><html><head><title>Test</title></head><body>Test</body></html>");

        builder.UseContentRoot(testProjectDir);

        builder.ConfigureAppConfiguration((_, config) =>
        {
            // Clear existing sources and rebuild with our connection string first
            // This ensures it's available during ConfigureDatabase()
            var sources = config.Sources.ToList();
            config.Sources.Clear();

            var configDict = new Dictionary<string, string?>
            {
                ["ConnectionStrings:Database"] = _connectionString,
                ["ConnectionStrings:Storage"] = _storageConnectionString ?? "disk://path=./files/test",
                ["DisableRateLimit"] = "true",
                ["CaptchaConfig:Provider"] = "HashPow",
                ["CaptchaConfig:HashPow:Difficulty"] = "8",
                ["XorKey"] = "integration-test-xor-key",
                ["Logging:LogLevel:Default"] = "Warning",
                ["Logging:LogLevel:Microsoft.AspNetCore"] = "Warning",
                ["Logging:LogLevel:Microsoft.EntityFrameworkCore"] = "Warning",
                ["Server:MetricPort"] = "0"
            };

            // Then add back all the original sources
            foreach (var source in sources)
            {
                config.Sources.Add(source);
            }

            // Add in-memory collection LAST so it overrides original sources (e.g. appsettings.Development.json)
            config.AddInMemoryCollection(configDict);
        });

        builder.ConfigureTestServices(services =>
        {
            services.RemoveAll(typeof(ICaptchaService));
            services.AddSingleton<ICaptchaService, HashPow>();

            // Replace the DbContext with our test connection string
            services.RemoveAll<DbContextOptions<AppDbContext>>();
            services.AddDbContext<AppDbContext>(options =>
            {
                options.UseNpgsql(_connectionString,
                    o => o.UseQuerySplittingBehavior(QuerySplittingBehavior.SplitQuery));
                options.EnableSensitiveDataLogging();
                options.EnableDetailedErrors();
            });

            // Reconfigure storage services if in RustFS mode
            if (_useRustfsStorage && _rustfsContainer is not null && !string.IsNullOrEmpty(_storageConnectionString))
            {
                services.RemoveAll(typeof(IBlobStorage));
                services.AddSingleton(StorageProviderFactory.Create(_storageConnectionString));
                Console.WriteLine(@"[ConfigureTestServices] RustFS storage service registered");
            }
        });
    }

    private async Task InitializePostgresAsync()
    {
        await _postgresContainer.StartAsync();
        _connectionString = _postgresContainer.GetConnectionString();
    }

    private async Task InitializeRustfsAsync()
    {
        if (_rustfsContainer is null)
            throw new InvalidOperationException("RustFS container is not initialized");

        await _rustfsContainer.StartAsync();
        var rustfsEndpoint = $"http://{_rustfsContainer.Hostname}:{_rustfsContainer.GetMappedPublicPort(9000)}";
        _storageConnectionString =
            $"s3://bucket=platform-test;endpoint={rustfsEndpoint};accessKey={TestStorageCredential};secretKey={TestStorageCredential};forcePathStyle=true;useHttp=true;";
    }

    public async ValueTask InitializeAsync()
    {
        Console.WriteLine(@"[InitializeAsync] Starting container initialization...");

        if (_useRustfsStorage && _rustfsContainer is not null)
            await InitializeRustfsAsync();

        await InitializePostgresAsync();

        // Set environment variable so it's available during configuration
        Environment.SetEnvironmentVariable("PLATFORM_ConnectionStrings__Database", _connectionString);

        var optionsBuilder = new DbContextOptionsBuilder<AppDbContext>();
        optionsBuilder.UseNpgsql(_connectionString);

        await using var context = new AppDbContext(optionsBuilder.Options);
        await context.Database.EnsureCreatedAsync();
    }

    public override async ValueTask DisposeAsync()
    {
        await _postgresContainer.DisposeAsync();

        if (_rustfsContainer is not null)
            await _rustfsContainer.DisposeAsync();

        await base.DisposeAsync();

        // Clean up test directory
        var testProjectDir = Path.Combine(Directory.GetCurrentDirectory(), $"test-{_testId}");
        if (Directory.Exists(testProjectDir))
        {
            try
            {
                Directory.Delete(testProjectDir, true);
            }
            catch
            {
                // Ignore cleanup errors
            }
        }
    }
}

/// <summary>
/// Collection to ensure tests don't run in parallel (share the same factory instance)
/// </summary>
[CollectionDefinition(nameof(IntegrationTestCollection))]
public class IntegrationTestCollection : ICollectionFixture<WebApplicationTestFactory>;
