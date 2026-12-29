using System.Net;
using System.Reflection;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.Admin;
using Platform.Web.Features.ATrust;
using Platform.Web.Infrastructure.Logging;
using Scalar.AspNetCore;
using Serilog;

namespace Platform.Web.Startup;

internal static class AppExtensions
{
    private static readonly StaticFileOptions DefaultStaticFileOptions = new()
    {
        OnPrepareResponse = ctx =>
        {
            ctx.Context.Response.GetTypedHeaders().CacheControl = ctx.Context.Request.Path == "/ui-showcase.html"
                ? new() { NoCache = true }
                : new() { Public = true, MaxAge = TimeSpan.FromDays(7) };
        }
    };

    private static readonly WebSocketOptions DefaultWebSocketOptions =
        new() { KeepAliveInterval = TimeSpan.FromMinutes(30) };

    // Only the published test application receives this setting. Check the peer before
    // forwarded headers, response caching, static files and WebSocket upgrades.
    internal static void UseTestClientAllowlist(this IApplicationBuilder app, string? clients)
    {
        if (clients is null)
            return;

        var allowed = clients.Split(',').Select(IPAddress.Parse).ToHashSet();
        app.Use((context, next) =>
        {
            var peer = context.Connection.RemoteIpAddress;
            if (peer is { IsIPv4MappedToIPv6: true })
                peer = peer.MapToIPv4();
            if (peer is not null && (IPAddress.IsLoopback(peer) || allowed.Contains(peer)))
                return next(context);

            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return Task.CompletedTask;
        });
    }

    extension(WebApplication app)
    {
        internal async Task RunServerAsync()
        {
            await using var scope = app.Services.CreateAsyncScope();
            var logger = scope.ServiceProvider.GetRequiredService<ILogger<Server>>();

            try
            {
                var version = typeof(Server).Assembly.GetCustomAttribute<AssemblyDescriptionAttribute>()?.Description;
                logger.SystemLog(version ?? "Platform", TaskStatus.Pending, LogLevel.Debug);
                await app.RunAsync();
            }
            catch (Exception exception)
            {
                logger.LogErrorMessage(exception, StaticLocalizer[nameof(Resources.Program.Server_Failed)]);
                throw;
            }
            finally
            {
                logger.SystemLog(StaticLocalizer[nameof(Resources.Program.Server_Exited)], TaskStatus.Exit,
                    LogLevel.Debug);

                await Log.CloseAndFlushAsync();
            }
        }

        internal void UseMiddlewares()
        {
            app.UseTestClientAllowlist(Environment.GetEnvironmentVariable("PLATFORM_TEST_CLIENTS"));
            app.UseATrustBoundary();
            app.UseRequestLocalization();

            app.UseWhen(ctx => !ctx.FromATrust(), local => local.UseResponseCaching());
            app.UseResponseCompression();

            app.UseCustomFavicon();
            app.UseStaticFiles(DefaultStaticFileOptions);

            app.UseWhen(ctx => !ctx.FromATrust(), local => local.UseForwardedHeaders());

            if (app.Environment.IsDevelopment())
            {
                app.UseDeveloperExceptionPage();
                app.UseOpenApi(options =>
                {
                    options.PostProcess += (document, _) => document.Servers.Clear();
                    options.Path = "/openapi/{documentName}.json";
                });
                // open ui in `/scalar/v1`
                app.MapScalarApiReference();
            }
            else
            {
                app.UseExceptionHandler("/error/500");
                app.UseHsts();
            }

            app.UseRouting();

            if (app.Configuration.GetValue<bool>("DisableRateLimit") is not true)
                app.UseRateLimiter();

            app.UseAuthentication();
            app.UseATrustIdentity();
            app.UseAuthorization();

            if (app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("RequestLogging"))
                app.UseRequestLogging();

            app.UseWebSockets(DefaultWebSocketOptions);
            app.UseTelemetry();

            app.MapHealthCheck();
            app.MapControllers();
            app.MapGet(UserInfo.BuiltInAdministratorAvatarUrl, () => Results.Stream(
                typeof(Program).Assembly.GetManifestResourceStream("Platform.Web.Resources.builtin-admin-avatar.png")!,
                "image/png")).ExcludeFromDescription();

            app.MapHub<AdminHub>("/hub/admin");

            app.UseIndexAsync();
        }
    }
}
