using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Infrastructure.Database;
using Platform.Web.Shared;
using Xunit;

namespace Platform.IntegrationTests.Tests.Api;

public sealed partial class SalesProjectsTests
{
    [Fact]
    public async Task ProjectReadsUseLocalCodesAndDisabledOwnersAreOnlyFilterable()
    {
        const string root = "/api/sales-projects";
        var admin = await Login(); using var client = admin.Client;
        var viewer = await Login(Role.User); using var reader = viewer.Client;
        var owner = await Login(Role.User); using var disabled = owner.Client;
        await GrantProjectAccess(admin, viewer);
        var input = await Input(admin);
        var assigned = input with { OwnerId = owner.UserId };
        var row = ProjectRow(assigned);
        await using (var scope = factory.Services.CreateAsyncScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Users.Where(u => u.Id == owner.UserId).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsDisabled, true), Token);
            db.SalesProjects.Add(row);
            await db.SaveChangesAsync(Token);
        }

        var meta = await Read(client, root + "/metadata");
        Assert.Contains(owner.UserId, OptionIds(meta.GetProperty("filterUsers")));
        Assert.DoesNotContain(owner.UserId, OptionIds(meta.GetProperty("users")));
        var query = $"{root}?search={row.Code}&ownerId={owner.UserId}";
        foreach (var session in new[] { viewer, admin })
        {
            var list = await Read(session.Client, query);
            var item = Assert.Single(list.GetProperty("items").EnumerateArray());
            foreach (var value in new[] { item, await Detail(session, row.Id) })
            {
                Assert.Equal(row.Id, value.GetProperty("id").GetGuid());
                Assert.Equal(row.Code, value.GetProperty("code").GetString());
                Assert.DoesNotContain(value.EnumerateObject(), field => field.Name.StartsWith("source", StringComparison.OrdinalIgnoreCase));
            }
        }
        var path = $"{root}/{row.Id}/basic";
        await BadRequest(client, path, new SalesProjectEdit(row.Version, assigned), true);
        var saved = await Send(client, path, new SalesProjectEdit(row.Version, input), true);
        Assert.Equal(admin.UserId, saved.GetProperty("ownerId").GetGuid());
        Assert.DoesNotContain(owner.UserId, OptionIds((await Read(client, root + "/metadata")).GetProperty("filterUsers")));
    }

    [Fact]
    public async Task BiddingAdvancesToClosingWithOnlyItsOwnSavedFieldsAndTasks()
    {
        var admin = await Login(); using var client = admin.Client;
        var row = ProjectRow(await Input(admin), 5);
        await SaveBoardRows(row);
        var path = $"/api/sales-projects/{row.Id}";
        var project = await Detail(admin, row.Id);
        Assert.False(project.GetProperty("stageReady").GetBoolean());
        using var response = await client.PostAsJsonAsync(path + "/advance", new SalesVersionInput(Version(project)), Token);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        var error = (await response.Content.ReadFromJsonAsync<JsonElement>(Token)).GetProperty("message").GetString();
        Assert.Contains("投标策略", error);
        Assert.Contains("标书检查及投标预演", error);
        Assert.DoesNotContain("报价", error);
        Assert.DoesNotContain("回退", error);
        Assert.DoesNotContain("项目资料", error);
        var saved = await Send(client, path + "/stage", FilledStage(Version(project), 5), true);
        var closing = await AdvanceToClosing(client, path, saved);
        Assert.Empty(Quotes(closing).EnumerateArray());
        Assert.Equal("5", Assert.Single(closing.GetProperty("content").GetProperty("stages").EnumerateObject()).Name);
    }

    [Fact]
    public async Task ProcurementRequiresItsOwnWorkAndApprovedQuote()
    {
        var sales = await Login(); using var client = sales.Client;
        var first = await Login(); using var firstClient = first.Client;
        var second = await Login(); using var secondClient = second.Client;
        var approvalVersion = await Configure(sales, first, second);
        var input = (await Input(sales)) with { ProjectType = "renewal" };
        var row = ProjectRow(input, 4);
        await SaveBoardRows(row);
        var path = $"/api/sales-projects/{row.Id}";
        var draft = await Draft(sales, row.Id, await Detail(sales, row.Id));
        await BadRequest(client, path + "/basic", new SalesProjectEdit(Version(draft), input with { EstimatedGrossProfit = null }), true);
        var quote = QuotePath(draft);
        var submitted = await Send(client, quote + "/submit", new SalesQuoteSubmitInput(Version(draft), approvalVersion));
        Assert.Equal("pending", Quotes(submitted)[0].GetProperty("status").GetString());
        var saved = await Send(client, path + "/stage", FilledStage(Version(submitted), 4), true);
        await AssertProcurementBlocked(client, path, saved);
        var reviewed = await Send(firstClient, quote + "/decision", new SalesDecisionInput(Version(saved), 0, true, "初审通过"));
        var approved = await Send(secondClient, quote + "/decision", new SalesDecisionInput(Version(reviewed), 1, true, "终审通过"));
        var closing = await AdvanceToClosing(client, path, approved);
        Assert.Equal(input.EstimatedGrossProfit, closing.GetProperty("estimatedGrossProfit").GetDecimal());
    }
}
