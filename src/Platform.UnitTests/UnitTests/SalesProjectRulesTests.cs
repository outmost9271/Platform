using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Shared;
using Xunit;

namespace Platform.UnitTests.UnitTests;

public sealed class SalesProjectRulesTests
{
    private static readonly ProjectQuoteLine Line = new(1, "网络设备", "交换机", "标准", 1, "台", 8, 10, 10, "13%", "");

    [Fact]
    public void DiscountsRoundBeforeQuantityAndBothTotalsRoundEachLineAwayFromZero()
    {
        var half = Line with { Quantity = 0.5m, CostPrice = 0.03m, ListPrice = 0.01m, UnitPrice = 0.01m };
        var free = Line with { CostPrice = 0, ListPrice = 0, UnitPrice = 0 };
        Assert.Equal((0.02m, 0.04m), SalesProjectRules.QuoteTotals(50, [], [half, half, free]));
        Assert.Equal((0.03m, 0.09m), SalesProjectRules.QuoteTotals(50, [], [half with { Quantity = 3 }]));
        Assert.Equal((0.01m, 0m), SalesProjectRules.QuoteTotals(0.01m, [], [free with { ListPrice = 100, UnitPrice = 0.01m }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(50, [], [half, half with { UnitPrice = 0 }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [], [free]));
        foreach (var rate in new[] { -1m, 0, 99.999m, 100.01m })
            Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(rate, [], [Line]));
    }

    [Fact]
    public void QuotesEnforceIndependentInclusiveTotalCeilingsAndLineCount()
    {
        var max = Line with { Quantity = 10_000, CostPrice = 100_000_000, ListPrice = 100_000_000, UnitPrice = 100_000_000 };
        Assert.Equal((1_000_000_000_000m, 1_000_000_000_000m), SalesProjectRules.QuoteTotals(100, [], [max]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [], [max, Line with { CostPrice = 0 }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [], [max, Line with { ListPrice = 0, UnitPrice = 0 }]));
        Assert.Equal((1000m, 800m), SalesProjectRules.QuoteTotals(100, [], [.. Enumerable.Repeat(Line, 100)]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [], [.. Enumerable.Repeat(Line, 101)]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [], []));
    }

    [Fact]
    public void QuoteGroupsMustBeContiguousAndShareOneProduct()
    {
        var other = Line with { GroupKey = 1_000_000, Product = "配件" };
        Assert.Equal((30m, 24m), SalesProjectRules.QuoteTotals(100, [], [other, Line, Line with { Name = "网关" }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [], [Line, other, Line]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [], [Line, Line with { Product = "配件" }]));
    }

    [Fact]
    public void QuoteRejectsInvalidMaterialDetailsOrPrices()
    {
        foreach (var invalid in new[] { Line with { GroupKey = 0 }, Line with { GroupKey = 1_000_001 },
            Line with { Product = " " }, Line with { Product = new string('组', 201) },
            Line with { Name = " " }, Line with { Name = new string('名', 201) },
            Line with { Specification = new string('规', 1001) }, Line with { Unit = "" }, Line with { Unit = new string('件', 21) },
            Line with { TaxRate = new string('税', 21) }, Line with { Remark = new string('注', 1001) },
            Line with { Quantity = 0 }, Line with { Quantity = 0.0001m }, Line with { Quantity = 1_000_001 },
            Line with { UnitPrice = -1 }, Line with { UnitPrice = 0.001m }, Line with { UnitPrice = 100_000_001 },
            Line with { ListPrice = -1 }, Line with { ListPrice = 10.001m }, Line with { ListPrice = 100_000_001 },
            Line with { CostPrice = -1 }, Line with { CostPrice = 0.001m }, Line with { CostPrice = 100_000_001 }, null! })
            Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [], [Line, invalid]));
    }

    [Fact]
    public void PartnersAreDistinctAndDoNotChangeOurPriceOrRequirePositiveMargins()
    {
        var first = new ProjectQuotePartner("Team A", 1_000_000_000_000m, "商务");
        var second = new ProjectQuotePartner("分销", 0.01m, "备货");
        ProjectQuotePartner[] four = [first, second, new("集成", 2, "施工"), new("总代", 1, "交付")];
        Assert.Equal((10m, 8m), SalesProjectRules.QuoteTotals(100, four, [Line]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [.. four, new("区域代理", 1, "协调")], [Line]));
        foreach (var invalid in new[] { second with { Name = " team a " }, second with { Name = " " },
            second with { Name = new string('名', 201) }, second with { Contribution = " " },
            second with { Contribution = new string('注', 201) }, second with { Amount = 0 },
            second with { Amount = 1_000_000_000_000.01m }, second with { Amount = 0.001m }, null! })
            Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(100, [first, invalid], [Line]));
    }

    [Fact]
    public void InitialApprovalSettingsHaveNoRoutesOrAssignments()
    {
        var config = new SalesApprovalConfiguration();
        Assert.Equal(1, config.Id);
        Assert.Equal(1, config.Version);
        var settings = config.Read();
        Assert.Empty(settings.Routes);
        Assert.Null(settings.DefaultRouteId);
        Assert.Empty(settings.Assignments);
        Assert.Null(settings.RouteFor(Guid.NewGuid()));
    }

    [Fact]
    public void ApprovalRoutesRequireUniqueIdsAndTrimmedNamesAndOneExistingDefault()
    {
        var route = new ProjectApprovalRoute(Guid.NewGuid(), "  Team A ", [new(" 初审 ", Guid.NewGuid()), new("复审", Guid.NewGuid())]);
        var other = route with { Id = Guid.NewGuid(), Name = "Team B" };
        var settings = SalesProjectRules.ApprovalSettings([route, other], other.Id, []);
        Assert.Equal("Team A", settings.Routes[0].Name);
        Assert.Equal("初审", settings.Routes[0].Steps[0].Label);
        Assert.Equal(other.Id, settings.RouteFor(Guid.NewGuid())!.Id);
        Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([], null, []));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([route], null, []));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([route], other.Id, []));
        foreach (var invalid in new[] { other with { Id = Guid.Empty }, other with { Id = route.Id },
            other with { Name = "team a" }, other with { Name = "\t" }, other with { Name = new string('名', 101) }, null! })
            Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([route, invalid], route.Id, []));
    }

    [Fact]
    public void ApprovalLevelsRequireTwoToTenNamedDistinctReviewersPerRoute()
    {
        var name = new string('名', 100);
        var route = new ProjectApprovalRoute(Guid.NewGuid(), $" {name} ",
            [.. Enumerable.Range(1, 10).Select(_ => new ProjectApprover($" {name} ", Guid.NewGuid()))]);
        var saved = Assert.Single(SalesProjectRules.ApprovalSettings([route], route.Id, []).Routes);
        Assert.Equal(name, saved.Name);
        Assert.All(saved.Steps, step => Assert.Equal(name, step.Label));
        var first = route.Steps[0];
        var second = route.Steps[1];
        foreach (var invalid in new[] { route with { Steps = [first] }, route with { Steps = [.. route.Steps, new("末级", Guid.NewGuid())] },
            route with { Steps = [first, first] }, route with { Steps = [first, second with { UserId = Guid.Empty }] },
            route with { Steps = [first, second with { Label = " " }] }, route with { Steps = [first, second with { Label = name + "字" }] },
            route with { Steps = [first, null!] } })
            Assert.Throws<ArgumentException>(() => SalesProjectRules.ApprovalSettings([invalid], route.Id, []));
    }

    [Fact]
    public void AnalysisReplacesAllFourteenItemsButOnlyRestampsChangedValues()
    {
        string[] keys = ["coach", "process", "needs", "decisionChain", "recognition", "competitors", "partners",
            "relationship", "technology", "business", "decision", "risks", "strategy", "nextPlan"];
        var items = keys.ToDictionary(key => key, key => new SalesAnalysisItemInput($"  内容：{key}\n", false));
        var first = SalesProjectRules.Analysis(items, null, DateTimeOffset.UnixEpoch, "销售");
        Assert.Equal(keys.Order(), first.Items.Keys.Order());
        Assert.All(first.Items, pair => {
            Assert.Equal($"内容：{pair.Key}", pair.Value.Text);
            Assert.Equal(first.UpdatedAt, pair.Value.UpdatedAt);
            Assert.Equal("销售", pair.Value.UpdatedByName);
        });

        items["coach"] = new("内容：coach", false);
        items["decisionChain"] = items["decisionChain"] with { Achieved = true };
        items["strategy"] = new(new string('策', 4000), false);
        items["risks"] = new(" \t\n", false);
        items.Remove("process");
        var time = DateTimeOffset.UnixEpoch.AddDays(1);
        var second = SalesProjectRules.Analysis(items, first, time, "主管");
        Assert.Equal(first.Items["coach"], second.Items["coach"]);
        Assert.True(second.Items["decisionChain"].Achieved);
        Assert.Equal(items["strategy"].Text, second.Items["strategy"].Text);
        foreach (var key in new[] { "decisionChain", "strategy" }) {
            Assert.Equal(time.ToString("O"), second.Items[key].UpdatedAt);
            Assert.Equal("主管", second.Items[key].UpdatedByName);
        }
        Assert.DoesNotContain("risks", second.Items.Keys);
        Assert.DoesNotContain("process", second.Items.Keys);
        Assert.Empty(SalesProjectRules.Analysis([], second, time, "主管").Items);
    }

    [Fact]
    public void AnalysisRejectsUnknownKeysBlankAchievementsAndOverlongText()
    {
        var items = new Dictionary<string, SalesAnalysisItemInput> { ["coach"] = new("分析", false) };
        foreach (var invalid in new SalesAnalysisItemInput[] { new(" \t\n", true), new(new string('字', 4001), false), null!, new(null!, false) }) {
            items["needs"] = invalid;
            Assert.Throws<ArgumentException>(() => SalesProjectRules.Analysis(items, null, DateTimeOffset.UnixEpoch, "销售"));
        }
        items.Remove("needs");
        items["Coach"] = new("", false);
        Assert.Throws<ArgumentException>(() => SalesProjectRules.Analysis(items, null, DateTimeOffset.UnixEpoch, "销售"));
    }

    [Fact]
    public void SixEditableStagesExposeOrderedFieldsAndTasksButNotTheClosedState()
    {
        Assert.Equal(6, SalesProjectRules.ClosingStage);
        Assert.Equal(7, SalesProjectRules.ClosedStage);
        var stages = SalesProjectRules.Stages;
        Assert.Equal([1, 2, 3, 4, 5, 6], stages.Select(stage => stage.Number));
        Assert.Equal("项目完结", stages[^1].Name);
        Assert.Equal(["问题（客户的问题是什么）", "动因（客户为什么要现在解决）", "方法（我们建议怎么做）",
            "价值（客户得到什么 / 谁得利）", "阻碍（什么会拦住这一单）"], stages[0].Fields);
        Assert.Equal(["方案与产品价值", "客户反馈", "关键需求匹配"], stages[1].Fields);
        Assert.Equal(["客户决策与审批流程", "预算落实情况", "立项安排"], stages[2].Fields);
        Assert.Equal(["采购方式", "采购要求", "关键时间", "投标准备要求"], stages[3].Fields);
        Assert.Equal(["投标策略", "材料准备说明"], stages[4].Fields);
        Assert.Equal(["项目结果", "完结日期", "实际签约金额", "项目总结"], stages[5].Fields);
        Assert.Equal(["客户需求明确", "时间规划清晰", "资金来源清楚"], stages[0].Tasks);
        Assert.Equal(["放大痛点构建优势", "POC/总部/样板点", "获得关键人支持"], stages[1].Tasks);
        Assert.Equal(["分析决策/审批流程", "获得组织认可/支持", "协助客户立项"], stages[2].Tasks);
        Assert.Equal(["赢单策略/引导采购方式", "厂商/渠道竞合分析", "设计采购文件/推动挂标"], stages[3].Tasks);
        Assert.Equal(["招标文件及分析", "标书检查及投标预演", "获得评委认可和支持"], stages[4].Tasks);
        Assert.Equal(["确认供货回款细节", "完成合同链签约", "完成发货确认订单"], stages[5].Tasks);
    }

    [Fact]
    public void FirstStageRequiresSevenFieldsAndEveryTaskIncludingTimePlanning()
    {
        var content = FilledStages(1);
        Assert.True(SalesProjectRules.StageReady(1, content));
        content.Budget = " ";
        Assert.False(SalesProjectRules.StageReady(1, content));
        content.Budget = "预算";
        content.Requirement = "";
        Assert.False(SalesProjectRules.StageReady(1, content));
        content.Requirement = "需求";
        Assert.True(content.Stages[1].CompletedTasks.Remove("时间规划清晰"));
        Assert.False(SalesProjectRules.StageReady(1, content));
    }

    [Fact]
    public void FollowUpSnapshotsRoundTripInTheProjectAggregateWithCamelCaseChannelReferences()
    {
        var customer = new ProjectContactSnapshot(Guid.NewGuid(), "客户代表");
        var channel = new ProjectChannelSnapshot(Guid.NewGuid(), "合作渠道",
            [new(Guid.NewGuid(), "渠道经理"), new(Guid.NewGuid(), "技术顾问")]);
        var entry = new ProjectFollowUp(Guid.NewGuid(), new DateOnly(2026, 5, 18), "项目交流", "回访",
            Guid.NewGuid(), "销售", DateTimeOffset.UtcNow, [customer], [channel]);
        var project = new SalesProject();
        project.Write(new ProjectContent { FollowUps = [entry] });

        // Channel unlink checks query the persisted JSON, not the API response.
        using var document = JsonDocument.Parse(project.Content);
        var stored = Assert.Single(document.RootElement.GetProperty("followUps").EnumerateArray());
        var contact = Assert.Single(stored.GetProperty("contacts").EnumerateArray());
        Assert.Equal(customer.Id, contact.GetProperty("id").GetGuid());
        Assert.Equal(customer.Name, contact.GetProperty("name").GetString());
        var linked = Assert.Single(stored.GetProperty("channels").EnumerateArray());
        Assert.Equal(channel.Id, linked.GetProperty("id").GetGuid());
        Assert.Equal(channel.FullName, linked.GetProperty("fullName").GetString());
        Assert.Equal(channel.Contacts, linked.GetProperty("contacts").EnumerateArray().Select(c =>
            new ProjectContactSnapshot(c.GetProperty("id").GetGuid(), c.GetProperty("name").GetString()!)));

        var saved = Assert.Single(project.Read().FollowUps);
        Assert.Equal(customer, Assert.Single(saved.Contacts));
        var snapshot = Assert.Single(saved.Channels!);
        Assert.Equal(channel.Id, snapshot.Id);
        Assert.Equal(channel.FullName, snapshot.FullName);
        Assert.Equal(channel.Contacts, snapshot.Contacts);
    }

    [Fact]
    public void EditingContactsPreservesHiddenChannelsUntilExplicitlyCleared()
    {
        var input = new SalesProjectInput("项目", Guid.NewGuid(), [Guid.NewGuid(), Guid.NewGuid()], Guid.NewGuid(), 1,
            "sprint", "initialContact", new DateOnly(2027, 3, 12));
        var channel = Guid.NewGuid();
        var project = new SalesProject { CustomerId = input.CustomerId, ChannelIds = [channel], ChannelNames = ["合作方"] };
        input.Apply(project, ["张工", "李工"], null);
        Assert.Equal(input.ContactIds, project.ContactIds);
        Assert.Equal(["张工", "李工"], project.ContactNames);
        Assert.Equal(channel, Assert.Single(project.ChannelIds));
        Assert.Equal("合作方", Assert.Single(project.ChannelNames));

        (input with { ChannelIds = [] }).Apply(project, ["张工", "李工"], []);
        Assert.Empty(project.ChannelIds);
        Assert.Empty(project.ChannelNames);
    }

    [Theory]
    [InlineData("under100k", true)]
    [InlineData("renewal", true)]
    [InlineData("initialContact", false)]
    public void ProjectPathFollowsItsType(string projectType, bool expected)
    {
        var project = new SalesProject { ProjectType = projectType, ContactIds = [Guid.NewGuid()], ContactNames = ["张工"] };
        Assert.Equal(expected, project.IsSimplified);
        project.ProjectType = expected ? "initialContact" : "renewal";
        Assert.Equal(!expected, project.IsSimplified);
    }

    [Theory]
    [InlineData("")]
    [InlineData("Renewal")]
    public void UnknownTypesDoNotSelectAPath(string projectType) =>
        Assert.Throws<ArgumentOutOfRangeException>(() => SalesProjectRules.IsSimplifiedType(projectType));

    [Fact]
    public void OnlySavedLinesCountForProgressRegardlessOfQuoteStatus()
    {
        var content = FilledStages(1, 2, 3, 4, 5, 6);
        var priced = Assert.Single(content.Quotes);
        var empty = content.CreateQuote();
        Assert.Equal(100m, empty.DiscountRate);
        Assert.Empty(empty.Partners);
        foreach (var status in new[] { "draft", "pending", "rejected", "withdrawn", "approved" }) {
            priced.Status = status;
            Assert.True(SalesProjectRules.StageReady(1, content));
            Assert.True(SalesProjectRules.StageReady(5, content));
            Assert.False(SalesProjectRules.StageReady(4, content));
        }
        content.Quotes.Remove(priced);
        foreach (var stage in SalesProjectRules.Stages) Assert.False(SalesProjectRules.StageReady(stage.Number, content));
        Assert.False(SalesProjectRules.CanComplete(6, content, true));
        Assert.False(SalesProjectRules.CanComplete(6, content, false));
        content.Quotes.Add(ApprovedQuote());
        Assert.True(SalesProjectRules.CanComplete(6, content, true));
        Assert.True(SalesProjectRules.CanComplete(6, content, false));
    }

    private static ProjectContent FilledStages(params int[] path)
    {
        var content = new ProjectContent { Requirement = "需求", Budget = "预算",
            Quotes = [new() { Lines = [Line], Total = 10, CostTotal = 8 }] };
        foreach (var number in path) {
            var stage = SalesProjectRules.Stages[number - 1];
            var fields = stage.Fields.ToDictionary(f => f, _ => "已确认");
            if (number == SalesProjectRules.ClosingStage) {
                fields["项目结果"] = "won";
                fields["完结日期"] = BusinessDate.Today.ToString("O");
                fields["实际签约金额"] = "0.01";
            }
            content.Stages[number] = new() { Fields = fields, CompletedTasks = stage.Tasks.ToList() };
        }
        return content;
    }

    private static ProjectQuote ApprovedQuote() => new() {
        Code = "BJ0001", Lines = [Line], Total = 10, CostTotal = 8,
        Status = "approved", Steps = [new() { Status = "approved" }, new() { Status = "approved" }]
    };

    [Fact]
    public void CopyCreatesAnIndependentDraftWithoutSubmissionOrApprovalData()
    {
        var content = new ProjectContent();
        var source = content.CreateQuote();
        source.Lines = [Line with { Quantity = 2, ListPrice = 50, UnitPrice = 45 }];
        source.Note = "含服务";
        source.DiscountRate = 90;
        source.Partners = [new("分销", 110, "备货"), new("集成", 120, "安装")];
        source.Total = 90;
        source.CostTotal = 16;
        source.Status = "withdrawn";
        source.CustomerName = "原客户";
        source.ProjectName = "原项目";
        source.ApprovalRouteId = Guid.NewGuid();
        source.ApprovalRouteName = "路线";
        source.SubmittedBy = source.WithdrawnBy = Guid.NewGuid();
        source.SubmittedByName = source.WithdrawnByName = "销售";
        source.SubmittedAt = source.WithdrawnAt = DateTimeOffset.UtcNow;
        source.Steps = [new() { Status = "approved", Opinion = "同意" }, new() { Status = "skipped" }];
        var copy = content.CreateQuote(source);
        Assert.NotEqual(source.Id, copy.Id);
        Assert.Equal("BJ0002", copy.Code);
        Assert.Equal("draft", copy.Status);
        Assert.Equal(source.Lines, copy.Lines);
        Assert.NotSame(source.Lines, copy.Lines);
        Assert.Equal(source.Note, copy.Note);
        Assert.Equal(source.Total, copy.Total);
        Assert.Equal(source.CostTotal, copy.CostTotal);
        Assert.Equal(source.DiscountRate, copy.DiscountRate);
        Assert.Equal(source.Partners, copy.Partners);
        Assert.NotSame(source.Partners, copy.Partners);
        Assert.Empty(copy.Steps);
        Assert.Null(copy.ApprovalRouteId);
        Assert.Null(copy.ApprovalRouteName);
        Assert.Null(copy.SubmittedBy);
        Assert.Null(copy.SubmittedAt);
        Assert.Null(copy.WithdrawnBy);
        Assert.Null(copy.WithdrawnAt);
        Assert.Empty(copy.SubmittedByName + copy.WithdrawnByName + copy.ProjectName + copy.CustomerName);
        copy.Lines.Clear();
        Assert.Single(source.Lines);
        content.Quotes.Remove(copy);
        var project = new SalesProject();
        project.Write(content);
        var restored = project.Read();
        Assert.Equal(source.Id, Assert.Single(restored.Quotes).Id);
        Assert.Equal("BJ0003", restored.CreateQuote().Code);
    }

    [Fact]
    public void WithdrawalPreservesCompletedDecisionsAndBlocksFurtherProcessing()
    {
        var author = Guid.NewGuid();
        var admin = Guid.NewGuid();
        var first = new ProjectApprovalStep { Status = "approved", Opinion = "已确认", DecidedAt = DateTimeOffset.UtcNow };
        var quote = new ProjectQuote { SubmittedBy = author, Status = "pending", Steps = [first, new() { Status = "pending" }, new()] };
        Assert.True(SalesProjectRules.CanWithdraw(quote, author, false));
        Assert.True(SalesProjectRules.CanWithdraw(quote, admin, true));
        Assert.False(SalesProjectRules.CanWithdraw(quote, admin, false));
        quote.SkipOutstandingSteps();
        Assert.Equal(["approved", "skipped", "skipped"], quote.Steps.Select(s => s.Status));
        Assert.Equal("已确认", first.Opinion);
        Assert.NotNull(first.DecidedAt);
        Assert.All(quote.Steps.Skip(1), step => Assert.Null(step.DecidedAt));
        quote.Status = "approved";
        Assert.True(SalesProjectRules.CanWithdraw(quote, author, false));
        Assert.False(SalesProjectRules.CanWithdraw(quote, admin, true));
        foreach (var status in new[] { "withdrawn", "draft", "rejected" }) {
            quote.Status = status;
            Assert.False(SalesProjectRules.CanWithdraw(quote, author, true));
            Assert.False(SalesProjectRules.BlocksSubmission(quote));
        }
    }

    [Fact]
    public void OnlyOneEffectiveApprovalCountsRegardlessOfDraftOrder()
    {
        var content = FilledStages(1, 4, 6);
        var approved = ApprovedQuote();
        content.Quotes = [new() { Status = "rejected" }, approved, new() { Status = "withdrawn" }, new()];
        Assert.Same(approved, SalesProjectRules.ApprovedQuote(content));
        Assert.True(SalesProjectRules.CanComplete(6, content, true));
        content.Quotes.Add(ApprovedQuote());
        Assert.False(SalesProjectRules.QuoteApproved(content));
        content.Quotes[^1].Status = "pending";
        Assert.False(SalesProjectRules.QuoteApproved(content));
        content.Quotes.RemoveAt(content.Quotes.Count - 1);
        approved.Status = "withdrawn";
        Assert.False(SalesProjectRules.CanComplete(6, content, true));
        Assert.DoesNotContain(content.Quotes, SalesProjectRules.BlocksSubmission);
    }

    [Theory]
    [InlineData(false, new[] { 1, 2, 3, 4, 5, 6 })]
    [InlineData(true, new[] { 1, 4, 6 })]
    public void CompletionRequiresApprovalAndEveryStageOnTheSelectedPath(bool isSimplified, int[] path)
    {
        Assert.Equal(path, SalesProjectRules.StagePath(isSimplified));
        var content = FilledStages(path);
        var last = path[^1];
        Assert.False(SalesProjectRules.StageReady(4, content));
        Assert.False(SalesProjectRules.CanComplete(last, content, isSimplified));
        content.Quotes.Add(ApprovedQuote());
        Assert.True(SalesProjectRules.StageReady(4, content));
        Assert.False(SalesProjectRules.StageReady(SalesProjectRules.ClosedStage, content));
        foreach (var number in Enumerable.Range(1, SalesProjectRules.ClosedStage))
            Assert.Equal(number == last, SalesProjectRules.CanComplete(number, content, isSimplified));

        foreach (var number in path) {
            var stage = SalesProjectRules.Stages[number - 1];
            var data = content.Stages[number];
            foreach (var field in stage.Fields) {
                var saved = data.Fields[field];
                data.Fields[field] = " ";
                Assert.False(SalesProjectRules.StageReady(stage.Number, content));
                Assert.False(SalesProjectRules.CanComplete(last, content, isSimplified));
                data.Fields[field] = saved;
            }
            foreach (var task in stage.Tasks) {
                Assert.True(data.CompletedTasks.Remove(task));
                Assert.False(SalesProjectRules.StageReady(stage.Number, content));
                Assert.False(SalesProjectRules.CanComplete(last, content, isSimplified));
                data.CompletedTasks.Add(task);
            }
        }
        Assert.True(SalesProjectRules.CanComplete(last, content, isSimplified));
    }

    [Theory]
    [InlineData("lost")]
    [InlineData("invalid")]
    public void NonWinningResultsRequireDateAndSummaryButNoAmountOrDelivery(string result)
    {
        var content = FilledStages(1, 4, 6);
        var closing = content.Stages[6];
        closing.Fields["项目结果"] = result;
        closing.Fields.Remove("实际签约金额");
        closing.CompletedTasks.Clear();
        Assert.False(SalesProjectRules.CanComplete(6, content, true));
        content.Quotes.Add(ApprovedQuote());
        Assert.True(SalesProjectRules.CanComplete(6, content, true));
        foreach (var key in new[] { "完结日期", "项目总结" }) {
            var saved = closing.Fields[key];
            closing.Fields[key] = " ";
            Assert.False(SalesProjectRules.CanComplete(6, content, true));
            closing.Fields[key] = saved;
        }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void CompletionRechecksDiscoveryEvenAfterAdvancement(bool isSimplified)
    {
        var path = SalesProjectRules.StagePath(isSimplified);
        var content = FilledStages([.. path]);
        content.Quotes.Add(ApprovedQuote());
        Assert.True(SalesProjectRules.CanComplete(path[^1], content, isSimplified));
        content.Budget = "";
        Assert.False(SalesProjectRules.CanComplete(path[^1], content, isSimplified));
        content.Budget = "预算";
        content.Stages[1].Fields.Clear();
        Assert.False(SalesProjectRules.StageReady(1, content));
        Assert.False(SalesProjectRules.CanComplete(path[^1], content, isSimplified));
    }

    [Theory]
    [InlineData("draft", new string[] { }, false)]
    [InlineData("pending", new[] { "approved", "pending" }, false)]
    [InlineData("rejected", new[] { "approved", "rejected" }, false)]
    [InlineData("rejected", new[] { "approved", "approved" }, false)]
    [InlineData("approved", new[] { "approved" }, false)]
    [InlineData("approved", new[] { "approved", "rejected" }, false)]
    [InlineData("approved", new[] { "pending", "approved" }, false)]
    [InlineData("approved", new[] { "approved", "approved", "pending" }, false)]
    [InlineData("approved", new[] { "approved", "approved", "approved" }, true)]
    [InlineData("withdrawn", new[] { "approved", "approved" }, false)]
    public void ProcurementAndCompletionCheckTheEffectiveQuoteAndEveryApprovalLevel(string status, string[] steps, bool ready)
    {
        var content = FilledStages(1, 2, 3, 4, 5, 6);
        content.Quotes.Add(new() {
            Status = status, Steps = [.. steps.Select(step => new ProjectApprovalStep { Status = step })]
        });
        content.Quotes.Add(new());
        Assert.Equal(ready, SalesProjectRules.StageReady(4, content));
        Assert.Equal(ready, SalesProjectRules.CanComplete(6, content, false));
        Assert.Equal(ready, SalesProjectRules.CanComplete(6, content, true));
    }
}
