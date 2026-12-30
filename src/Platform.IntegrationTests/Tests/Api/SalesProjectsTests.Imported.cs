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
    public async Task ImportedBiddingAdvancesToClosingWithOnlyItsOwnSavedFieldsAndTasks()
    {
        var admin = await Login(); using var client = admin.Client;
        var input = await Input(admin);
        var row = ProjectRow(input with { ProjectStatus = "unknown", EstimatedGrossProfit = null }, 5);
        row.SourceId = Guid.NewGuid().ToString("N");
        row.OpportunityAmount = null;
        row.ContactIds = [];
        row.ContactNames = [];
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
        Assert.Empty(closing.GetProperty("contacts").EnumerateArray());
        Assert.Equal(JsonValueKind.Null, closing.GetProperty("estimatedGrossProfit").ValueKind);
    }

    [Fact]
    public async Task SourceProjectsAreSearchableWithoutMakingUnknownStatusOrDisabledOwnersAssignable()
    {
        const string root = "/api/sales-projects";
        var admin = await Login(); using var client = admin.Client;
        var viewer = await Login(Role.User); using var reader = viewer.Client;
        var owner = await Login(Role.User); using var disabled = owner.Client;
        await GrantProjectAccess(admin, viewer);
        var input = await Input(admin);
        var row = ProjectRow(input with { OwnerId = owner.UserId, ProjectStatus = "unknown" });
        row.SourceId = Guid.NewGuid().ToString("N");
        row.SourceStage = "需求识别";
        row.SourceType = "接触类";
        row.SourceStatus = "其他";
        row.SourceIssue = "来源渠道编号：private-channel-123";
        row.Write(new() { Events = [new(row.CreatedAt, Guid.Empty, "系统", "directorySync", row.SourceIssue)] });
        row.OpportunityAmount = null;
        row.EstimatedGrossProfit = null;
        row.ContactIds = [];
        row.ContactNames = [];
        await using (var scope = factory.Services.CreateAsyncScope()) {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            await db.Users.Where(u => u.Id == owner.UserId).ExecuteUpdateAsync(s => s.SetProperty(u => u.IsDisabled, true), Token);
            db.SalesProjects.Add(row);
            await db.SaveChangesAsync(Token);
        }

        var meta = await Read(client, root + "/metadata");
        Assert.Contains(owner.UserId, OptionIds(meta.GetProperty("filterUsers")));
        Assert.DoesNotContain(owner.UserId, OptionIds(meta.GetProperty("users")));
        var query = $"{root}?search={row.SourceId}&projectStatus=unknown&ownerId={owner.UserId}";
        var item = Assert.Single((await Read(reader, query)).GetProperty("items").EnumerateArray());
        Assert.False(item.TryGetProperty("sourceFields", out _));
        var detail = await Detail(viewer, row.Id);
        foreach (var value in new[] { item, detail }) {
            Assert.Equal(row.Id, value.GetProperty("id").GetGuid());
            Assert.Equal(row.SourceId, value.GetProperty("sourceId").GetString());
            Assert.Equal(row.SourceStage, value.GetProperty("sourceStage").GetString());
            Assert.Equal(row.SourceType, value.GetProperty("sourceType").GetString());
            Assert.Equal(row.SourceStatus, value.GetProperty("sourceStatus").GetString());
            Assert.Equal(JsonValueKind.Null, value.GetProperty("sourceIssue").ValueKind);
            Assert.Equal(JsonValueKind.Null, value.GetProperty("opportunityAmount").ValueKind);
            Assert.Equal(JsonValueKind.Null, value.GetProperty("estimatedGrossProfit").ValueKind);
            AssertLinks(value, [], null);
        }
        Assert.Empty(detail.GetProperty("sourceFields").EnumerateArray());
        Assert.DoesNotContain("private-channel-123", detail.GetRawText());
        Assert.Empty((await Read(reader, query + "&maxAmount=1")).GetProperty("items").EnumerateArray());
        var original = await Detail(admin, row.Id);
        Assert.Equal(row.SourceIssue, original.GetProperty("sourceIssue").GetString());
        Assert.Equal(row.SourceIssue, Assert.Single(original.GetProperty("content").GetProperty("events").EnumerateArray()).GetProperty("description").GetString());

        var path = $"{root}/{row.Id}";
        var unknown = input with { ProjectStatus = "unknown" };
        await BadRequest(client, root, unknown);
        await BadRequest(client, path + "/basic", new SalesProjectEdit(Version(detail), unknown), true);
        var saved = await Send(client, path + "/stage", FirstStage(Version(detail)), true);
        Assert.True(saved.GetProperty("stageReady").GetBoolean());
        var advanced = await Send(client, path + "/advance", new SalesVersionInput(Version(saved)));
        Assert.Equal(2, advanced.GetProperty("stage").GetInt32());
        var retain = input with { OwnerId = owner.UserId };
        var edited = await Send(client, path + "/basic", new SalesProjectEdit(Version(advanced), retain), true);
        Assert.Equal(owner.UserId, edited.GetProperty("ownerId").GetGuid());
        Assert.Equal(row.SourceId, edited.GetProperty("sourceId").GetString());
        Assert.Equal(2, edited.GetProperty("stage").GetInt32());
        Assert.Equal(retain.EstimatedGrossProfit, edited.GetProperty("estimatedGrossProfit").GetDecimal());
        Assert.False(edited.GetProperty("stageReady").GetBoolean());
        var assigned = await Send(client, path + "/basic", new SalesProjectEdit(Version(edited), input), true);
        await BadRequest(client, path + "/basic", new SalesProjectEdit(Version(assigned), retain), true);
        Assert.DoesNotContain(owner.UserId, OptionIds((await Read(client, root + "/metadata")).GetProperty("filterUsers")));
    }

    [Fact]
    public async Task ImportedProcurementRequiresItsOwnWorkAndApprovedQuoteButNotBasicsOrDiscovery()
    {
        var sales = await Login(); using var client = sales.Client;
        var first = await Login(); using var firstClient = first.Client;
        var second = await Login(); using var secondClient = second.Client;
        var approvalVersion = await Configure(sales, first, second);
        var input = (await Input(sales)) with { ProjectType = "renewal" };
        var row = ProjectRow(input with { EstimatedGrossProfit = null }, 4);
        row.SourceId = Guid.NewGuid().ToString("N");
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
        Assert.Equal(JsonValueKind.Null, closing.GetProperty("estimatedGrossProfit").ValueKind);
    }

    [Fact]
    public async Task ImportedAwardRemainsOpenForWorkButUndatedSignedProjectIsReadOnly()
    {
        var admin = await Login(); using var client = admin.Client;
        var input = await Input(admin);
        var award = ProjectRow(input with { EstimatedGrossProfit = null }, 6);
        award.SourceId = Guid.NewGuid().ToString("N");
        award.SourceStage = "项目中标";
        var signed = ProjectRow(input with { EstimatedGrossProfit = null }, 7, "won");
        signed.SourceId = Guid.NewGuid().ToString("N");
        signed.SourceStage = "已签约";
        signed.CompletedDate = null;
        await SaveBoardRows(award, signed);

        var path = $"/api/sales-projects/{award.Id}";
        var project = await Detail(admin, award.Id);
        AssertClosing(project, false);
        var followed = await Send(client, path + "/follow-ups", new SalesFollowUpInput(Version(project), BeijingToday,
            "核对合同", ContactIds: input.ContactIds));
        AssertClosing(followed, false);
        Assert.Empty(Quotes(followed).EnumerateArray());
        var analysis = await Send(client, path + "/analysis", new SalesAnalysisInput(0, new() { ["needs"] = new("确认需求", false) }), true);
        Assert.True(analysis.GetProperty("canEdit").GetBoolean());
        await BadRequest(client, path + "/complete", new SalesCompletionInput(Version(followed)));
        var saved = await Send(client, path + "/stage", ClosingInput(Version(followed)), true);
        AssertClosing(saved, true);
        var completed = await Send(client, path + "/complete", new SalesCompletionInput(Version(saved)));
        Assert.Equal("won", completed.GetProperty("result").GetString());
        Assert.Empty(Quotes(completed).EnumerateArray());

        var closed = await Detail(admin, signed.Id);
        Assert.Equal(7, closed.GetProperty("stage").GetInt32());
        Assert.Equal("won", closed.GetProperty("result").GetString());
        Assert.Equal(JsonValueKind.Null, closed.GetProperty("completedDate").ValueKind);
        Assert.Empty(closed.GetProperty("content").GetProperty("stages").EnumerateObject());
        Assert.Empty(Quotes(closed).EnumerateArray());
        await ExpectStatus(client, HttpMethod.Put, $"/api/sales-projects/{signed.Id}/basic",
            new SalesProjectEdit(Version(closed), input), HttpStatusCode.Conflict);
    }
}
