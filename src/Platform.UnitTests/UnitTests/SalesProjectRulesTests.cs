using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;
using Xunit;

namespace Platform.UnitTests.UnitTests;

public sealed class SalesProjectRulesTests
{
    private static readonly ProjectQuotePricing Standard = ProjectQuotePricing.Default;
    private static readonly ProjectQuoteLine Line = new(1, "网络设备", "gateway", "交换机", "标准", 1, "台", 8, 10, 10, "13%", "");

    [Fact]
    public void SalesAndPurchasesRoundIndependentlyPerLineRegardlessOfVendorRates()
    {
        var pricing = Standard with { Rates = new(0.4m, 0.001m, 0.6m) };
        var half = Line with { Quantity = 0.5m, CostPrice = 0.03m, UnitPrice = 0.01m, Amount = 0.01m };
        var free = Line with { CostPrice = 0, UnitPrice = 0, Amount = 0 };
        var cloud = half with { GroupKey = 2, Category = "cloud", Quantity = 1 };
        var service = Line with { GroupKey = 3, Category = "service", UnitPrice = 9.24m, Amount = 9.24m };
        Assert.Equal((0.02m, 0.04m), SalesProjectRules.QuoteTotals(pricing, [half, half, free]));
        Assert.Equal((0.03m, 0.09m), SalesProjectRules.QuoteTotals(pricing, [half with { Quantity = 3, Amount = 0.03m }]));
        Assert.Equal((9.26m, 8.05m), SalesProjectRules.QuoteTotals(pricing, [half, cloud, service]));
        Assert.Equal((9.26m, 8.05m), SalesProjectRules.QuoteTotals(Standard, [half, cloud, service]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [half, half with { UnitPrice = 0 }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [half, half with { Amount = 0 }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [free]));
    }

    [Fact]
    public void EveryModeRequiresAllVendorRatesButOnlyChecksSalesPriceAndAmountAgainstPricing()
    {
        foreach (var pricing in new[] { Standard, Standard with { Mode = "categoryTotal", Gateway = 10 },
            Standard with { Mode = "total", Total = 10 } }) {
            Assert.Equal((10m, 8m), SalesProjectRules.QuoteTotals(pricing, [Line]));
            var discounted = pricing with { Rates = new(0.8m, 0.001m, 0.999m) };
            Assert.Equal((10m, 8m), SalesProjectRules.QuoteTotals(discounted, [Line]));
            Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [Line with { UnitPrice = 9 }]));
            Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [Line with { Amount = 11 }]));
            foreach (var rates in new ProjectQuoteRates[] { null!, new(0, 1, 1), new(1, -1, 1), new(1, 0.0009m, 1),
                new(1, 1, 0.9999m), new(1, 1.001m, 1), new(1, 1, 80) })
                Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing with { Rates = rates }, [Line]));
        }
    }

    [Fact]
    public void ManualSalesPriceCanChangeWithoutChangingTheVendorQuote()
    {
        var pricing = Standard with { Rates = new(0.8m, 1, 1) };
        var line = Line with { UnitPrice = 12, Amount = 12 };
        Assert.Equal((12m, 8m), SalesProjectRules.QuoteTotals(pricing, [line]));
        Assert.Equal((5m, 8m), SalesProjectRules.QuoteTotals(pricing, [line with { UnitPrice = 5, Amount = 5 }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [line with { UnitPrice = 12.001m }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [line with { UnitPrice = 100_000_001, Amount = 100_000_001 }]));
    }

    [Fact]
    public void PricingRequiresExactModeAndAllValuesWithinTheirModeSpecificBounds()
    {
        var byCategory = Standard with { Mode = "categoryTotal", Gateway = 10 };
        var total = Standard with { Mode = "total", Total = 10 };
        foreach (var invalid in new[] { null!, Standard with { Mode = "Discount" }, Standard with { Mode = null! },
            Standard with { Total = 1 }, Standard with { Gateway = -1 }, Standard with { Cloud = 1 },
            Standard with { Gateway = 100, Cloud = 100, Service = 100 },
            byCategory with { Total = 1 }, byCategory with { Gateway = 0 }, byCategory with { Gateway = -1 },
            byCategory with { Gateway = 0.001m }, byCategory with { Gateway = 1_000_000_000_000.01m },
            byCategory with { Cloud = 1 }, total with { Service = 1 }, total with { Total = 0 },
            total with { Total = -1 }, total with { Total = 10.001m }, total with { Total = 1_000_000_000_000.01m } })
            Assert.Throws<ArgumentException>(() => SalesProjectRules.CalculateQuote(invalid, [Line]));
    }

    [Fact]
    public void TotalAllocatesByRoundedWeightsThenRemainderAndOriginalOrderAcrossCategories()
    {
        var pricing = new ProjectQuotePricing("total", 0, 0, 0, 0.03m, new(0.001m, 1, 0.5m));
        // Purchase weights in cents: 0, 1, 1, 3. Leftover cents go to the last row and then the first tied row.
        var zero = Line with { Quantity = 0.49m, CostPrice = 0.01m, UnitPrice = 0, Amount = 0 };
        var first = zero with { GroupKey = 4, Quantity = 0.5m, UnitPrice = 0.02m, Amount = 0.01m };
        var second = zero with { GroupKey = 2, Category = "cloud", Quantity = 1 };
        var last = zero with { GroupKey = 3, Category = "service", Quantity = 3, UnitPrice = 0.01m, Amount = 0.02m };
        Assert.Equal((0.03m, 0.05m), SalesProjectRules.QuoteTotals(pricing, [zero, first, second, last]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [zero, second, first, last]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [zero, first, second, last with { Amount = 0.03m }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.CalculateQuote(pricing, [zero]));
    }

    [Fact]
    public void CategoryTotalsPoolSeparateGroupsAndPermitFreeCategoriesAndRoundedZeroUnitPrices()
    {
        var pricing = new ProjectQuotePricing("categoryTotal", 10, 0.01m, 0, 0, new(0.5m, 1, 0.8m));
        var first = Line with { CostPrice = 1, UnitPrice = 3.33m, Amount = 3.33m };
        var cloud = Line with { GroupKey = 2, Category = "cloud", Quantity = 3, UnitPrice = 0, Amount = 0.01m };
        var last = first with { GroupKey = 3, Quantity = 2, UnitPrice = 3.34m, Amount = 6.67m };
        var service = Line with { GroupKey = 4, Category = "service", UnitPrice = 0, Amount = 0 };
        var tiny = first with { CostPrice = 0.01m, Quantity = 0.49m, UnitPrice = 0, Amount = 0 };
        Assert.Equal((10.01m, 35m), SalesProjectRules.QuoteTotals(pricing, [first, tiny, cloud, last, service]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(pricing, [first, cloud, last with { UnitPrice = 3.33m }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.CalculateQuote(pricing, [first, cloud with { CostPrice = 0 }]));
    }

    [Fact]
    public void LargeWeightsDoNotOverflowAndAllocatedUnitPricesAndCombinedTotalsRemainBounded()
    {
        const decimal limit = 1_000_000_000_000m;
        var pricing = new ProjectQuotePricing("total", 0, 0, 0, limit, new(0.001m, 1, 1));
        var huge = Line with { Quantity = 1_000_000, CostPrice = 500_000, UnitPrice = 500_000, Amount = limit / 2 };
        Assert.Equal((limit, limit), SalesProjectRules.QuoteTotals(pricing, [huge, huge]));
        var boundary = huge with { Quantity = 10_000, CostPrice = 100_000_000, UnitPrice = 100_000_000, Amount = limit };
        Assert.Equal((limit, limit), SalesProjectRules.QuoteTotals(pricing, [boundary]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.CalculateQuote(pricing, [boundary with { Quantity = 9999.999m }]));
        var byCategory = pricing with { Mode = "categoryTotal", Gateway = limit, Total = 0 };
        Assert.Equal((limit, limit), SalesProjectRules.QuoteTotals(byCategory, [boundary]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.CalculateQuote(byCategory with { Cloud = 0.01m },
            [boundary with { CostPrice = 1 }, Line with { GroupKey = 2, Category = "cloud" }]));
    }

    [Fact]
    public void QuotesEnforceIndependentInclusiveTotalCeilingsAndLineCount()
    {
        var max = Line with { Quantity = 10_000, CostPrice = 100_000_000, UnitPrice = 100_000_000, Amount = 1_000_000_000_000m };
        Assert.Equal((1_000_000_000_000m, 1_000_000_000_000m), SalesProjectRules.QuoteTotals(Standard, [max]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(Standard, [max, Line with { CostPrice = 0 }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(Standard, [max, Line with { UnitPrice = 0, Amount = 0 }]));
        Assert.Equal((1000m, 800m), SalesProjectRules.QuoteTotals(Standard, [.. Enumerable.Repeat(Line, 100)]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(Standard, [.. Enumerable.Repeat(Line, 101)]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(Standard, []));
    }

    [Fact]
    public void QuoteGroupsMustBeContiguousAndShareOneProduct()
    {
        var other = Line with { GroupKey = 1_000_000, Product = "配件" };
        Assert.Equal((30m, 24m), SalesProjectRules.QuoteTotals(Standard, [other, Line, Line with { Name = "网关" }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(Standard, [Line, other, Line]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(Standard, [Line, Line with { Product = "配件" }]));
        Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(Standard, [Line, Line with { Category = "cloud" }]));
    }

    [Fact]
    public void QuoteRejectsInvalidMaterialDetailsOrPrices()
    {
        foreach (var invalid in new[] { Line with { GroupKey = 0 }, Line with { GroupKey = 1_000_001 },
            Line with { Product = " " }, Line with { Product = new string('组', 201) },
            Line with { GroupKey = 2, Category = "Gateway" }, Line with { GroupKey = 2, Category = null! },
            Line with { Amount = -1 }, Line with { Amount = 10.001m },
            Line with { Name = " " }, Line with { Name = new string('名', 201) },
            Line with { Specification = new string('规', 1001) }, Line with { Unit = "" }, Line with { Unit = new string('件', 21) },
            Line with { TaxRate = new string('税', 21) }, Line with { Remark = new string('注', 1001) },
            Line with { Quantity = 0 }, Line with { Quantity = 0.0001m }, Line with { Quantity = 1_000_001 },
            Line with { UnitPrice = -1 }, Line with { UnitPrice = 0.001m }, Line with { UnitPrice = 100_000_001 },
            Line with { CostPrice = -1 }, Line with { CostPrice = 0.001m }, Line with { CostPrice = 100_000_001 }, null! })
            Assert.Throws<ArgumentException>(() => SalesProjectRules.QuoteTotals(Standard, [Line, invalid]));
    }

    private static readonly ProjectQuoteContractRow GroupRow = new("group", "7", Line.Product, "", "", "", "", "", null, true);
    private static readonly ProjectQuoteContractRow ItemRow = new("item", "7.2", Line.Name, Line.Specification, "1", Line.Unit, Line.TaxRate, "", 18, false);

    [Fact]
    public void ContractRowsMustFollowPricedLinesAndTheirGroupBoundariesEvenForIdenticalProducts()
    {
        var note = new ProjectQuoteContractRow("note", "7.1", "说明", "", "", "", "", "", 409.5m, true);
        var other = GroupRow with { Number = "9" };
        var item = ItemRow with { Number = "9.1" };
        var quote = new ProjectQuote { Lines = [Line, Line with { GroupKey = 3 }] };
        Assert.Null(SalesProjectRules.ContractRowsError(quote));
        quote.ContractRows = [GroupRow, note, ItemRow, note with { Number = "7.3" }, other, item];
        Assert.Null(SalesProjectRules.ContractRowsError(quote));
        foreach (var invalid in new List<ProjectQuoteContractRow>[] {
            [], [ItemRow, other, item], [GroupRow, note, other, item], [GroupRow, ItemRow, ItemRow],
            [GroupRow, ItemRow, other], [GroupRow, ItemRow, other, item, item], [GroupRow, ItemRow, other, ItemRow],
            [GroupRow, ItemRow, other, note, item], [GroupRow, ItemRow, other with { Name = "其他" }, item] }) {
            quote.ContractRows = invalid;
            Assert.NotNull(SalesProjectRules.ContractRowsError(quote));
        }
        quote.Lines = [Line, Line];
        quote.ContractRows = [GroupRow, ItemRow, other, item];
        Assert.NotNull(SalesProjectRules.ContractRowsError(quote));
    }

    [Fact]
    public void ContractRowsBoundLayoutAndRequireMatchingMaterialAndExactQuantity()
    {
        var blank = new ProjectQuoteContractRow("blank", "", "", "", "", "", "", "", null, false);
        var quote = new ProjectQuote { Lines = [Line], ContractRows = [GroupRow, ItemRow, .. Enumerable.Repeat(blank, 497)] };
        Assert.Null(SalesProjectRules.ContractRowsError(quote));
        quote.ContractRows!.Add(blank);
        Assert.NotNull(SalesProjectRules.ContractRowsError(quote));
        foreach (var invalid in new ProjectQuoteContractRow[] { null!, blank with { Name = "合计" }, blank with { Merged = true },
            blank with { Height = 0 }, blank with { Height = 409.51m }, blank with { Kind = "header" },
            blank with { Kind = "note", Number = "7.3", Name = "说明", TaxRate = "6%" } }) {
            quote.ContractRows = [GroupRow, ItemRow, invalid];
            Assert.NotNull(SalesProjectRules.ContractRowsError(quote));
        }
        foreach (var invalid in new[] { ItemRow with { Name = "机柜" }, ItemRow with { Number = "7.0" },
            ItemRow with { Quantity = "2" }, ItemRow with { Quantity = "0,01" }, ItemRow with { Quantity = "1.0000" },
            ItemRow with { Quantity = "" }, ItemRow with { Unit = "" }, ItemRow with { Unit = "箱" },
            ItemRow with { Quantity = "", Unit = "" }, ItemRow with { Merged = true, Specification = "" },
            ItemRow with { Specification = null! }, ItemRow with { Remark = "\0" }, ItemRow with { Remark = new string('注', 1001) } }) {
            quote.ContractRows = [GroupRow, invalid];
            Assert.NotNull(SalesProjectRules.ContractRowsError(quote));
        }
    }

    [Fact]
    public void ContractRowsKeepThousandsSeparatorsAndLeaveInferredServiceQuantitiesBlank()
    {
        var service = ItemRow with { Number = "7.3", Name = "服务", Specification = "", Quantity = "", Unit = "", Merged = true };
        var quote = new ProjectQuote {
            Lines = [Line with { Quantity = 1000.125m }, Line with { Name = "服务", Specification = "", Quantity = 1.25m, Unit = "项" }],
            ContractRows = [GroupRow, ItemRow with { Quantity = "1,000.125" }, service]
        };
        Assert.Null(SalesProjectRules.ContractRowsError(quote));
        quote.ContractRows[1] = ItemRow with { Quantity = "1,000.12" };
        Assert.NotNull(SalesProjectRules.ContractRowsError(quote));
    }

    [Fact]
    public void ContractRowJsonRequiresEveryFieldAndRejectsOriginalPricesAndExtraPayloads()
    {
        var row = JsonSerializer.SerializeToNode(GroupRow, ProjectJson.Options)!.AsObject();
        Assert.Equal(GroupRow, row.Deserialize<ProjectQuoteContractRow>(ProjectJson.Options));
        foreach (var key in new[] { "kind", "number", "name", "specification", "quantity", "unit", "taxRate", "remark", "height", "merged" }) {
            var invalid = row.DeepClone().AsObject();
            Assert.True(invalid.Remove(key));
            Assert.Throws<JsonException>(() => invalid.Deserialize<ProjectQuoteContractRow>(ProjectJson.Options));
        }
        foreach (var key in new[] { "listPrice", "costPrice", "unitPrice", "amount", "discount", "formula", "xml", "other" }) {
            var invalid = row.DeepClone();
            invalid[key] = 42;
            Assert.Throws<JsonException>(() => invalid.Deserialize<ProjectQuoteContractRow>(ProjectJson.Options));
        }
        foreach (var (key, value) in new (string, JsonNode?)[] { ("merged", "true"), ("height", "18"), ("quantity", 1) }) {
            var invalid = row.DeepClone();
            invalid[key] = value;
            Assert.Throws<JsonException>(() => invalid.Deserialize<ProjectQuoteContractRow>(ProjectJson.Options));
        }
    }

    [Fact]
    public void ContractChainAllowsAnyExistingWinnerAndDoesNotRequirePositiveMargins()
    {
        var quote = new ProjectQuote();
        Assert.Null(SalesProjectRules.ContractChainError(quote));
        quote.WinningTier = 1;
        Assert.NotNull(SalesProjectRules.ContractChainError(quote));
        var first = new ProjectQuotePartner(Guid.NewGuid(), "渠道甲", 1_000_000_000_000m, ["商务推进"]);
        var second = new ProjectQuotePartner(Guid.NewGuid(), "分销", 0.01m, ["过单垫资"]);
        quote.Partners = [first, second, new(Guid.NewGuid(), "集成", 2, ["集成总包", "中标投标"]), new(Guid.NewGuid(), "总代", 1, ["实施交付", "售后维保"])];
        for (var tier = 0; tier <= 4; tier++) {
            quote.WinningTier = tier;
            Assert.Null(SalesProjectRules.ContractChainError(quote));
        }
        quote.WinningTier = -1;
        Assert.NotNull(SalesProjectRules.ContractChainError(quote));
        quote.WinningTier = 5;
        Assert.NotNull(SalesProjectRules.ContractChainError(quote));
        quote.WinningTier = 0;
        quote.Partners.Add(new(Guid.NewGuid(), "区域代理", 1, ["商务推进"]));
        Assert.NotNull(SalesProjectRules.ContractChainError(quote));
        foreach (var invalid in new[] { second with { ChannelId = first.ChannelId }, second with { ChannelId = null },
            second with { ChannelId = Guid.Empty }, second with { Name = null }, second with { Name = " " },
            second with { Name = new string('名', 201) }, second with { Amount = 0 },
            second with { Amount = 1_000_000_000_000.01m }, second with { Amount = 0.001m }, null! }) {
            quote.Partners = [first, invalid];
            Assert.NotNull(SalesProjectRules.ContractChainError(quote));
        }
    }

    [Fact]
    public void ContractRolesAreExactAndDistinctWithinEachTierAndOptionalOnlyForOurCompany()
    {
        string[] all = ["实施交付", "过单垫资", "中标投标", "商务推进", "集成总包", "售前支持", "售后维保"];
        var partner = new ProjectQuotePartner(Guid.NewGuid(), "集成商", 10, all);
        var quote = new ProjectQuote { CompanyRoles = all, Partners = [partner] };
        Assert.Null(SalesProjectRules.ContractChainError(quote));
        foreach (var roles in new string[][] { null!, [null!], [""], ["业务"], ["实施交付 "], ["售前支持", "售前支持"] }) {
            quote.CompanyRoles = roles;
            Assert.NotNull(SalesProjectRules.ContractChainError(quote));
            quote.CompanyRoles = [];
            quote.Partners[0] = partner with { Roles = roles };
            Assert.NotNull(SalesProjectRules.ContractChainError(quote));
            quote.Partners[0] = partner;
        }
        Assert.Null(SalesProjectRules.ContractChainError(quote));
        quote.Partners[0] = partner with { Roles = [] };
        Assert.NotNull(SalesProjectRules.ContractChainError(quote));
    }

    [Fact]
    public void QuoteSnapshotsRequireTheNewChainFieldsAndRejectLegacyPartnerData()
    {
        var quote = new ProjectQuote { Partners = [new(Guid.NewGuid(), "渠道", 10, ["商务推进"])] };
        var snapshot = JsonSerializer.SerializeToNode(quote, ProjectJson.Options)!.AsObject();
        foreach (var key in new[] { "companyRoles", "winningTier", "partners" }) {
            var invalid = snapshot.DeepClone().AsObject();
            Assert.True(invalid.Remove(key));
            Assert.Throws<JsonException>(() => invalid.Deserialize<ProjectQuote>(ProjectJson.Options));
        }
        snapshot["winningTier"] = "0";
        Assert.Throws<JsonException>(() => snapshot.Deserialize<ProjectQuote>(ProjectJson.Options));
        snapshot["winningTier"] = 0;
        var partner = snapshot["partners"]![0]!.AsObject();
        foreach (var key in new[] { "channelId", "name", "amount", "roles" }) {
            var invalid = partner.DeepClone().AsObject();
            Assert.True(invalid.Remove(key));
            Assert.Throws<JsonException>(() => invalid.Deserialize<ProjectQuotePartner>(ProjectJson.Options));
        }
        Assert.Throws<JsonException>(() => partner.Deserialize<SalesQuotePartnerInput>(ProjectJson.Options));
        partner["contribution"] = "商务";
        Assert.Throws<JsonException>(() => snapshot.Deserialize<ProjectQuote>(ProjectJson.Options));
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
    public void ApprovalLevelsRequireOneToTenNamedDistinctReviewersPerRoute()
    {
        var name = new string('名', 100);
        var route = new ProjectApprovalRoute(Guid.NewGuid(), $" {name} ",
            [.. Enumerable.Range(1, 10).Select(_ => new ProjectApprover($" {name} ", Guid.NewGuid()))]);
        var saved = Assert.Single(SalesProjectRules.ApprovalSettings([route], route.Id, []).Routes);
        Assert.Equal(name, saved.Name);
        Assert.All(saved.Steps, step => Assert.Equal(name, step.Label));
        Assert.False(saved.AllowSelfApproval);
        var first = route.Steps[0];
        var second = route.Steps[1];
        var single = route with { Steps = [first], AllowSelfApproval = true };
        var normalized = Assert.Single(SalesProjectRules.ApprovalSettings([single], route.Id, []).Routes);
        Assert.True(normalized.AllowSelfApproval);
        Assert.Equal(name, Assert.Single(normalized.Steps).Label);
        foreach (var invalid in new[] { route with { Steps = [] }, route with { Steps = [.. route.Steps, new("末级", Guid.NewGuid())] },
            single with { Steps = [first, first] }, route with { Steps = [first, second with { UserId = Guid.Empty }] },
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
        Assert.Equal(["项目结果"], stages[5].Fields);
        Assert.Equal(["客户需求明确", "时间规划清晰", "资金来源清楚"], stages[0].Tasks);
        Assert.Equal(["放大痛点构建优势", "POC/总部/样板点", "获得关键人支持"], stages[1].Tasks);
        Assert.Equal(["分析决策/审批流程", "获得组织认可/支持", "协助客户立项"], stages[2].Tasks);
        Assert.Equal(["赢单策略/引导采购方式", "厂商/渠道竞合分析", "设计采购文件/推动挂标"], stages[3].Tasks);
        Assert.Equal(["招标文件及分析", "标书检查及投标预演", "获得评委认可和支持"], stages[4].Tasks);
        Assert.Empty(stages[5].Tasks);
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
    public void OpportunityAmountsPreserveFenAndRejectExtraPlacesBeforeRounding()
    {
        foreach (var amount in new[] { 0.01m, 1m, 1.5m, 123.09m, 9_999_999_999.99m })
            Assert.True(SalesProjectRules.ValidOpportunityAmount(amount));
        foreach (var amount in new[] { -1m, 0m, 0.009m, 1.230m, 1.239m, 10_000_000_000m })
            Assert.False(SalesProjectRules.ValidOpportunityAmount(amount));
    }

    [Fact]
    public void EstimatedGrossProfitMustBeInFenAndWithinTheOpportunity()
    {
        foreach (var profit in new decimal?[] { null, -1m, 0m, 0.009m, 1.230m, 1.239m, 10.01m })
            Assert.False(SalesProjectRules.ValidEstimatedGrossProfit(profit, 10m));
        Assert.False(SalesProjectRules.ValidEstimatedGrossProfit(1m, null));
        Assert.True(SalesProjectRules.ValidEstimatedGrossProfit(0.01m, 0.01m));
        Assert.True(SalesProjectRules.ValidEstimatedGrossProfit(9_999_999_999.99m, 9_999_999_999.99m));
    }

    [Fact]
    public void BasicEditsReplaceProjectFlagsIndependently()
    {
        var input = new SalesProjectInput("项目", Guid.NewGuid(), [Guid.NewGuid()], Guid.NewGuid(), 1, 0.25m,
            "sprint", "initialContact", new DateOnly(2027, 3, 12));
        var project = new SalesProject();
        (input with { IsImportant = true }).Apply(project, ["张工"], null);
        Assert.True(project.IsImportant);
        Assert.False(project.IsLowRisk);
        (input with { IsLowRisk = true }).Apply(project, ["张工"], null);
        Assert.False(project.IsImportant);
        Assert.True(project.IsLowRisk);
        input.Apply(project, ["张工"], null);
        Assert.False(project.IsImportant);
        Assert.False(project.IsLowRisk);
    }

    [Fact]
    public void EditingContactsPreservesHiddenChannelsUntilExplicitlyCleared()
    {
        var input = new SalesProjectInput("项目", Guid.NewGuid(), [Guid.NewGuid(), Guid.NewGuid()], Guid.NewGuid(), 1, 0.25m,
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
    [InlineData("other", false)]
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
    public void StageErrorNamesOnlyMissingFieldsAndTasksInTheCurrentStage()
    {
        var first = SalesProjectRules.Stages[0];
        var content = FilledStages(1, 5);
        content.Budget = " ";
        content.Stages[1].Fields.Remove(first.Fields[2]);
        content.Stages[1].CompletedTasks.Remove(first.Tasks[1]);
        var error = SalesProjectRules.StageError(1, content);
        Assert.Contains("预算或资金情况", error);
        Assert.Contains(first.Fields[2], error);
        Assert.Contains(first.Tasks[1], error);
        Assert.DoesNotContain("客户需求", error);
        Assert.DoesNotContain(first.Fields[0], error);
        Assert.DoesNotContain(first.Tasks[0], error);
        Assert.DoesNotContain("报价", error);
        Assert.Null(SalesProjectRules.StageError(5, content));
    }

    [Fact]
    public void SimpleQuoteRequiresIndependentCentAmountsAndNoStandardPricingOrMaterials()
    {
        const decimal max = 1_000_000_000_000m;
        var content = FilledStages(4);
        var quote = content.CreateQuote(kind: "simple");
        quote.Status = "approved";
        quote.Steps = [new() { Status = "approved", UserId = Guid.NewGuid() }];
        foreach (var (total, cost) in new[] { (0.01m, 0m), (0.01m, max), (max, max) }) {
            quote.Total = total;
            quote.CostTotal = cost;
            Assert.Same(quote, SalesProjectRules.ApprovedQuote(content));
            Assert.True(SalesProjectRules.StageReady(4, content));
        }
        foreach (var (total, cost) in new[] { (0m, 0m), (-1m, 0m), (1m, -0.01m), (1.001m, 0m), (1m, 0.001m),
            (max + 0.01m, 0m), (1m, max + 0.01m) }) {
            quote.Total = total;
            quote.CostTotal = cost;
            Assert.NotNull(SalesProjectRules.SimpleQuoteError(quote));
            Assert.False(SalesProjectRules.StageReady(4, content));
        }
        quote.Total = 10;
        quote.CostTotal = 8;
        quote.Lines.Add(Line);
        Assert.False(SalesProjectRules.QuoteApproved(content));
        quote.Lines.Clear();
        quote.Pricing = Standard with { Mode = "total", Total = 10 };
        Assert.False(SalesProjectRules.QuoteApproved(content));
        quote.Pricing = Standard;
        quote.Partners.Add(new(Guid.NewGuid(), "渠道", 12, ["商务推进"]));
        Assert.False(SalesProjectRules.QuoteApproved(content));
        quote.Partners.Clear();
        Assert.True(SalesProjectRules.QuoteApproved(content));
        content.Quotes.Add(ApprovedQuote());
        Assert.Null(SalesProjectRules.ApprovedQuote(content));
    }

    [Fact]
    public void DecisionsRespectSnapshotOrderUniqueReviewersAndExplicitSelfApproval()
    {
        var author = Guid.NewGuid();
        var other = Guid.NewGuid();
        var quote = new ProjectQuote {
            Kind = "simple", SubmittedBy = author, Status = "pending",
            Steps = [new() { UserId = other, Status = "pending" }, new() { UserId = author }]
        };
        Assert.False(SalesProjectRules.CanDecide(quote, other, 0));
        quote.AllowSelfApproval = true;
        Assert.True(SalesProjectRules.CanDecide(quote, other, 0));
        Assert.False(SalesProjectRules.CanDecide(quote, author, 0));
        Assert.False(SalesProjectRules.CanDecide(quote, author, 1));
        quote.Steps[1].Status = "pending";
        Assert.False(SalesProjectRules.CanDecide(quote, other, 0));
        quote.Steps[0].Status = "approved";
        Assert.True(SalesProjectRules.CanDecide(quote, author, 1));
        quote.Steps[0].UserId = author;
        Assert.False(SalesProjectRules.CanDecide(quote, author, 1));
        quote.Steps[0].UserId = other;
        quote.AllowSelfApproval = false;
        Assert.False(SalesProjectRules.CanDecide(quote, author, 1));
        quote.AllowSelfApproval = true;
        quote.SubmittedBy = null;
        Assert.False(SalesProjectRules.CanDecide(quote, author, 1));
    }

    [Fact]
    public void ProcurementNeedsSavedLinesAndPositiveTotalOnTheApprovedQuoteItself()
    {
        var content = FilledStages(4);
        var draft = content.CreateQuote();
        Assert.Equal(new ProjectQuotePricing("discount", 0, 0, 0, 0, new(1, 1, 1)), draft.Pricing);
        Assert.Empty(draft.CompanyRoles);
        Assert.Equal(0, draft.WinningTier);
        Assert.Empty(draft.Partners);
        draft.Lines = [Line];
        draft.Total = 10;
        var approved = ApprovedQuote();
        content.Quotes.Add(approved);
        approved.Lines.Clear();
        Assert.False(SalesProjectRules.StageReady(4, content));
        approved.Lines.Add(Line);
        approved.Total = 0;
        Assert.False(SalesProjectRules.StageReady(4, content));
        approved.Total = 10;
        Assert.True(SalesProjectRules.StageReady(4, content));
    }

    private static ProjectContent FilledStages(params int[] path)
    {
        var content = new ProjectContent();
        if (path.Contains(1)) { content.Requirement = "需求"; content.Budget = "预算"; }
        foreach (var number in path) {
            var stage = SalesProjectRules.Stages[number - 1];
            var fields = stage.Fields.ToDictionary(f => f, _ => "已确认");
            content.Stages[number] = new() { Fields = fields, CompletedTasks = stage.Tasks.ToList() };
            if (number == SalesProjectRules.ClosingStage) {
                fields["项目结果"] = "won";
                content.Stages[number].SalesOrderIds = [Guid.NewGuid()];
            }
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
        source.Lines = [Line with { Quantity = 2, UnitPrice = 45, Amount = 90 }];
        source.ContractRows = [GroupRow, ItemRow with { Quantity = "2" }];
        source.Note = "含服务";
        source.Pricing = new("total", 0, 0, 0, 90, new(0.16m, 0.001m, 1));
        source.CompanyRoles = ["售前支持"];
        source.WinningTier = 1;
        source.Partners = [new(Guid.NewGuid(), "分销", 110, ["过单垫资"]), new(Guid.NewGuid(), "集成", 120, ["实施交付", "售后维保"])];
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
        Assert.Equal(source.ContractRows, copy.ContractRows);
        Assert.NotSame(source.ContractRows, copy.ContractRows);
        Assert.Equal(source.Note, copy.Note);
        Assert.Equal(source.Total, copy.Total);
        Assert.Equal(source.CostTotal, copy.CostTotal);
        Assert.Equal(source.Pricing, copy.Pricing);
        Assert.Equal(source.CompanyRoles, copy.CompanyRoles);
        Assert.Equal(source.WinningTier, copy.WinningTier);
        Assert.Equal(JsonSerializer.Serialize(source.Partners), JsonSerializer.Serialize(copy.Partners));
        copy.CompanyRoles[0] = "商务推进";
        copy.Partners[1].Roles[0] = "集成总包";
        copy.Partners.Clear();
        Assert.Equal("售前支持", Assert.Single(source.CompanyRoles));
        Assert.Equal("实施交付", source.Partners[1].Roles[0]);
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
        Assert.Equal(source.Pricing, restored.Quotes[0].Pricing);
        Assert.Equal(source.ContractRows, restored.Quotes[0].ContractRows);
        Assert.Equal(source.CompanyRoles, restored.Quotes[0].CompanyRoles);
        Assert.Equal(source.WinningTier, restored.Quotes[0].WinningTier);
        Assert.Equal(source.Partners[1].ChannelId, restored.Quotes[0].Partners[1].ChannelId);
        Assert.Equal(source.Partners[1].Name, restored.Quotes[0].Partners[1].Name);
        Assert.Equal(source.Partners[1].Roles, restored.Quotes[0].Partners[1].Roles);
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
        var content = FilledStages(4);
        var approved = ApprovedQuote();
        content.Quotes = [new() { Status = "rejected" }, approved, new() { Status = "withdrawn" }, new()];
        Assert.Same(approved, SalesProjectRules.ApprovedQuote(content));
        Assert.True(SalesProjectRules.StageReady(4, content));
        content.Quotes.Add(ApprovedQuote());
        Assert.False(SalesProjectRules.QuoteApproved(content));
        content.Quotes[^1].Status = "pending";
        Assert.False(SalesProjectRules.QuoteApproved(content));
        content.Quotes.RemoveAt(content.Quotes.Count - 1);
        approved.Status = "withdrawn";
        Assert.False(SalesProjectRules.StageReady(4, content));
        Assert.DoesNotContain(content.Quotes, SalesProjectRules.BlocksSubmission);
    }

    [Theory]
    [InlineData(false, new[] { 1, 2, 3, 4, 5, 6 })]
    [InlineData(true, new[] { 1, 4, 6 })]
    public void EachStageRequiresOnlyItsOwnSavedWorkAndOnlyProcurementRequiresApproval(bool isSimplified, int[] path)
    {
        Assert.Equal(path, SalesProjectRules.StagePath(isSimplified));
        foreach (var number in path) {
            var content = FilledStages(number);
            if (number == SalesProjectRules.QuoteStage) {
                Assert.False(SalesProjectRules.StageReady(number, content));
                content.Quotes.Add(ApprovedQuote());
            }
            Assert.True(SalesProjectRules.StageReady(number, content));
            Assert.Equal(number == SalesProjectRules.ClosingStage, SalesProjectRules.CanComplete(number, content));
            var stage = SalesProjectRules.Stages[number - 1];
            var data = content.Stages[number];
            foreach (var field in stage.Fields) {
                var saved = data.Fields[field];
                data.Fields[field] = " ";
                Assert.False(SalesProjectRules.StageReady(number, content));
                data.Fields[field] = saved;
            }
            foreach (var task in stage.Tasks) {
                Assert.True(data.CompletedTasks.Remove(task));
                Assert.False(SalesProjectRules.StageReady(number, content));
                data.CompletedTasks.Add(task);
            }
        }
        var closing = FilledStages(6);
        Assert.False(SalesProjectRules.StageReady(SalesProjectRules.ClosedStage, closing));
        foreach (var number in Enumerable.Range(1, SalesProjectRules.ClosedStage))
            Assert.Equal(number == SalesProjectRules.ClosingStage, SalesProjectRules.CanComplete(number, closing));
    }

    [Theory]
    [InlineData("won", true, false)]
    [InlineData("lost", true, true)]
    [InlineData("invalid", true, true)]
    [InlineData("", false, false)]
    [InlineData("open", false, false)]
    [InlineData("unknown", false, false)]
    public void ClosingRequiresAnAllowedSavedOutcomeAndOrdersForWins(string result, bool normal, bool early)
    {
        var content = new ProjectContent();
        content.Stages[6] = new() { Fields = new() { ["项目结果"] = result }, SalesOrderIds = result == "won" ? [Guid.NewGuid()] : null };
        Assert.Equal(normal, SalesProjectRules.CanComplete(6, content));
        content.EarlyClosingFrom = 1;
        Assert.Equal(early, SalesProjectRules.CanComplete(6, content));
    }

    [Fact]
    public void OnlyWinningDraftsAcceptNonEmptyDistinctOrderIds()
    {
        var content = FilledStages(6);
        var closing = content.Stages[6];
        var first = Guid.NewGuid();
        Guid[]?[] invalidSelections = [null, [], [Guid.Empty], [first, first]];
        foreach (var invalid in invalidSelections) {
            closing.SalesOrderIds = invalid;
            Assert.False(SalesProjectRules.CanComplete(6, content));
        }
        closing.SalesOrderIds = [first, Guid.NewGuid()];
        Assert.True(SalesProjectRules.CanComplete(6, content));
        var project = new SalesProject();
        project.Write(content);
        Assert.Equal(closing.SalesOrderIds, project.Read().Stages[6].SalesOrderIds);
        foreach (var result in new[] { "", "lost", "invalid" }) {
            closing.Fields["项目结果"] = result;
            Assert.NotNull(SalesProjectRules.ClosingError(closing, false));
        }
        closing.SalesOrderIds = null;
        project.Write(content);
        Assert.DoesNotContain("salesOrderIds", project.Content);
        Assert.True(SalesProjectRules.CanComplete(6, content));
    }

    [Theory]
    [InlineData("draft", new string[] { }, false)]
    [InlineData("pending", new[] { "approved", "pending" }, false)]
    [InlineData("rejected", new[] { "approved", "rejected" }, false)]
    [InlineData("rejected", new[] { "approved", "approved" }, false)]
    [InlineData("approved", new string[] { }, false)]
    [InlineData("approved", new[] { "approved" }, true)]
    [InlineData("approved", new[] { "approved", "rejected" }, false)]
    [InlineData("approved", new[] { "pending", "approved" }, false)]
    [InlineData("approved", new[] { "approved", "approved", "pending" }, false)]
    [InlineData("approved", new[] { "approved", "approved", "approved" }, true)]
    [InlineData("withdrawn", new[] { "approved", "approved" }, false)]
    public void OnlyProcurementChecksTheEffectiveQuoteAndEveryApprovalLevel(string status, string[] steps, bool ready)
    {
        var content = FilledStages(4, 5, 6);
        content.Quotes.Add(new() {
            Status = status, Lines = [Line], Total = 10, Steps = [.. steps.Select(step => new ProjectApprovalStep { Status = step })]
        });
        content.Quotes.Add(new());
        Assert.Equal(ready, SalesProjectRules.StageReady(4, content));
        Assert.True(SalesProjectRules.StageReady(5, content));
        Assert.True(SalesProjectRules.CanComplete(6, content));
    }
}
