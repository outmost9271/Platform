using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.SalesProjects.Models;

// A project is a transaction boundary: stages, independent quotes and audit events are
// persisted together. Queryable identity/ownership/state fields remain relational.
public sealed class SalesProject
{
    private static readonly string EmptyContent = JsonSerializer.Serialize(new ProjectContent(), ProjectJson.Options);

    public Guid Id { get; set; } = Guid.CreateVersion7();
    [MaxLength(40)] public string Code { get; set; } = "XM" + Guid.NewGuid().ToString("N")[..12].ToUpperInvariant();
    [MaxLength(200)] public string Name { get; set; } = "";
    public Guid CustomerId { get; set; }
    // Explicit choice, never a placeholder row in the customer's directory.
    public bool ContactsUnknown { get; set; }
    // Ordered snapshots survive renames, deletions and changes to the customer's channel links.
    public Guid[] ContactIds { get; set; } = [];
    public string[] ContactNames { get; set; } = [];
    public Guid[] ChannelIds { get; set; } = [];
    public string[] ChannelNames { get; set; } = [];
    public Guid OwnerId { get; set; }
    // Keep numeric unconstrained so the check rejects sub-fen precision before any rounding.
    public decimal OpportunityAmount { get; set; }
    public decimal EstimatedGrossProfit { get; set; }
    public int Stage { get; set; } = 1;
    [MaxLength(16)] public string Result { get; set; } = "open";
    [MaxLength(16)] public string ProjectStatus { get; set; } = "";
    public bool IsImportant { get; set; }
    public bool IsLowRisk { get; set; }
    [MaxLength(16)] public string ProjectType { get; set; } = "";
    [NotMapped] public bool IsSimplified => SalesProjectRules.IsSimplifiedType(ProjectType);
    public DateOnly ExpectedSigningDate { get; set; }
    public DateOnly? CompletedDate { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public long Version { get; set; } = 1;
    public string Content { get; set; } = EmptyContent;
    public ProjectContent Read() => JsonSerializer.Deserialize<ProjectContent>(Content, ProjectJson.Options)!;
    public void Write(ProjectContent content) => Content = JsonSerializer.Serialize(content, ProjectJson.Options);

    // Analysis only appends an event, leaving workflow snapshots intact.
    internal void AppendEvent(ProjectEvent entry)
    {
        var content = JsonNode.Parse(Content)!;
        content["events"]!.AsArray().Add(JsonSerializer.SerializeToNode(entry, ProjectJson.Options));
        Content = content.ToJsonString(ProjectJson.Options);
    }
}

// Only confirmed wins own orders. A draft selection lives in ProjectStageData instead.
internal sealed class SalesProjectOrder
{
    public Guid OrderId { get; init; }
    public Guid ProjectId { get; init; }
    public DateTimeOffset LinkedAt { get; init; }
    public Guid? LinkedBy { get; init; }
}

public sealed class SalesProjectAnalysis
{
    public Guid ProjectId { get; set; }
    public long Version { get; set; }
    public string Content { get; set; } = "{}";
    internal ProjectAnalysisData Read() => JsonSerializer.Deserialize<ProjectAnalysisData>(Content, ProjectJson.Options)!;

    // Capture the same normalized items as the current analysis, not a reference to the mutable row.
    internal SalesProjectAnalysisArchive? Write(ProjectAnalysisData data, SalesProject project, DateTimeOffset time, bool archive)
    {
        Version++;
        Content = JsonSerializer.Serialize(data, ProjectJson.Options);
        if (!archive) return null;
        return new() {
            ProjectId = ProjectId, Version = Version, Time = time, UserName = data.UpdatedByName,
            Stage = project.Stage, Name = project.Name, Content = Content,
            Goals = [.. data.Items.Where(pair => pair.Value.Achieved).Select(pair => pair.Key)]
        };
    }
}

public sealed class SalesProjectAnalysisArchive
{
    public Guid ProjectId { get; init; }
    public long Version { get; init; }
    public DateTimeOffset Time { get; init; }
    public string UserName { get; init; } = "";
    public int Stage { get; init; }
    [MaxLength(200)] public string Name { get; init; } = "";
    // History only needs these summaries. Fetch the full snapshot for a single version on demand.
    public string[] Goals { get; init; } = [];
    public string Content { get; init; } = "{}";
    internal ProjectAnalysisData Read() => JsonSerializer.Deserialize<ProjectAnalysisData>(Content, ProjectJson.Options)!;
}

internal sealed record ProjectAnalysisData(string UpdatedAt, string UpdatedByName, Dictionary<string, ProjectAnalysisItem> Items);
internal sealed record ProjectAnalysisItem(string Text, bool Achieved, string UpdatedAt, string UpdatedByName);

public sealed class SalesApprovalConfiguration
{
    public int Id { get; set; } = 1;
    public long Version { get; set; } = 1;
    public string Content { get; set; } = """{"routes":[],"defaultRouteId":null,"assignments":[]}""";

    internal ProjectApprovalSettings Read() => JsonSerializer.Deserialize<ProjectApprovalSettings>(Content, ProjectJson.Options)!;
    internal void Write(ProjectApprovalSettings settings) => Content = JsonSerializer.Serialize(settings, ProjectJson.Options);
}

public sealed record ProjectApprovalRoute(Guid Id, string Name, List<ProjectApprover> Steps, bool AllowSelfApproval = false);
public sealed record ProjectApprovalAssignment(Guid UserId, Guid RouteId);
internal sealed record ProjectApprovalSettings(List<ProjectApprovalRoute> Routes, Guid? DefaultRouteId,
    List<ProjectApprovalAssignment> Assignments)
{
    public ProjectApprovalRoute? RouteFor(Guid submitterId)
    {
        var routeId = Assignments.SingleOrDefault(a => a.UserId == submitterId)?.RouteId ?? DefaultRouteId;
        return Routes.SingleOrDefault(r => r.Id == routeId);
    }
}

public static class ProjectJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web);
}

public sealed class ProjectContent
{
    public string Requirement { get; set; } = "";
    public string Budget { get; set; } = "";
    public Dictionary<int, ProjectStageData> Stages { get; set; } = new();
    // Only the explicit early-closing command sets this. A missing historical form is not evidence of a shortcut.
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public int? EarlyClosingFrom { get; set; }
    public List<ProjectFollowUp> FollowUps { get; set; } = [];
    public List<ProjectQuote> Quotes { get; set; } = [];
    public int NextQuoteNumber { get; set; } = 1;

    // A display number is never reused after deletion. Decisions and links use the immutable ID.
    public ProjectQuote CreateQuote(ProjectQuote? source = null, string kind = "standard")
    {
        var draft = new ProjectQuote {
            Code = $"BJ{NextQuoteNumber++:D4}", Kind = source?.Kind ?? kind,
            Total = source?.Total ?? 0, CostTotal = source?.CostTotal ?? 0
        };
        if (source is { Kind: "standard" })
        {
            draft.Note = source.Note;
            draft.Pricing = source.Pricing;
            draft.CompanyRoles = [.. source.CompanyRoles];
            draft.WinningTier = source.WinningTier;
            draft.Partners = [.. source.Partners.Select(p => p with { Roles = [.. p.Roles] })];
            draft.Lines = [.. source.Lines];
            if (source.ContractRows != null) draft.ContractRows = [.. source.ContractRows];
        }
        Quotes.Add(draft);
        return draft;
    }

    public List<ProjectEvent> Events { get; set; } = [];
    public Guid? CompletedBy { get; set; }
}

public sealed record ProjectContactSnapshot(Guid Id, string Name);
public sealed record ProjectChannelSnapshot(Guid Id, string FullName, ProjectContactSnapshot[] Contacts);
public sealed record ProjectFollowUp(Guid Id, DateOnly Date, string Content, string NextPlan,
    Guid UserId, string UserName, DateTimeOffset CreatedAt,
    [property: JsonRequired] ProjectContactSnapshot[] Contacts,
    [property: JsonRequired] ProjectChannelSnapshot[]? Channels);

public sealed class ProjectStageData
{
    public Dictionary<string, string> Fields { get; set; } = new();
    public List<string> CompletedTasks { get; set; } = [];
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Guid[]? SalesOrderIds { get; set; }
}

public sealed class ProjectQuote
{
    [JsonRequired] public Guid Id { get; init; } = Guid.CreateVersion7();
    [JsonRequired] public string Code { get; init; } = "";
    public string Kind { get; set; } = "standard";
    public string Status { get; set; } = "draft";
    public string Note { get; set; } = "";
    [JsonRequired] public ProjectQuotePricing Pricing { get; set; } = ProjectQuotePricing.Default;
    [JsonRequired] public string[] CompanyRoles { get; set; } = [];
    [JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] public int WinningTier { get; set; }
    [JsonRequired] public List<ProjectQuotePartner> Partners { get; set; } = [];
    public List<ProjectQuoteLine> Lines { get; set; } = [];
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public List<ProjectQuoteContractRow>? ContractRows { get; set; }
    public decimal Total { get; set; }
    [JsonRequired] public decimal CostTotal { get; set; }
    public Guid? SubmittedBy { get; set; }
    public string SubmittedByName { get; set; } = "";
    public DateTimeOffset? SubmittedAt { get; set; }
    public string ProjectName { get; set; } = "";
    public string CustomerName { get; set; } = "";
    public Guid? WithdrawnBy { get; set; }
    public string WithdrawnByName { get; set; } = "";
    public DateTimeOffset? WithdrawnAt { get; set; }
    public Guid? ApprovalRouteId { get; set; }
    public string? ApprovalRouteName { get; set; }
    public bool AllowSelfApproval { get; set; }
    public List<ProjectApprovalStep> Steps { get; set; } = [];

    internal void SkipOutstandingSteps()
    {
        foreach (var step in Steps.Where(s => s.Status is "pending" or "waiting"))
            step.Status = "skipped";
    }
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ProjectQuoteRates(
    [property: JsonRequired] decimal Gateway,
    [property: JsonRequired] decimal Cloud,
    [property: JsonRequired] decimal Service);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ProjectQuotePricing(
    [property: JsonRequired] string Mode,
    [property: JsonRequired] decimal Gateway,
    [property: JsonRequired] decimal Cloud,
    [property: JsonRequired] decimal Service,
    [property: JsonRequired] decimal Total,
    [property: JsonRequired] ProjectQuoteRates Rates)
{
    public static readonly ProjectQuotePricing Default = new("discount", 0, 0, 0, 0, new(1, 1, 1));
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ProjectQuotePartner(
    [property: JsonRequired] Guid? ChannelId,
    [property: JsonRequired] string? Name,
    [property: JsonRequired] decimal Amount,
    [property: JsonRequired] string[] Roles);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ProjectQuoteLine(
    [property: JsonRequired] int GroupKey,
    [property: JsonRequired] string Product,
    [property: JsonRequired] string Category,
    [property: JsonRequired] string Name,
    [property: JsonRequired] string Specification,
    [property: JsonRequired] decimal Quantity,
    [property: JsonRequired] string Unit,
    [property: JsonRequired] decimal CostPrice,
    [property: JsonRequired] decimal UnitPrice,
    [property: JsonRequired] decimal Amount,
    [property: JsonRequired] string TaxRate,
    [property: JsonRequired] string Remark);

// Only non-price cells and row layout. Prices always come from the corresponding quote line.
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
public sealed record ProjectQuoteContractRow(
    [property: JsonRequired] string Kind,
    [property: JsonRequired] string Number,
    [property: JsonRequired] string Name,
    [property: JsonRequired] string Specification,
    [property: JsonRequired] string Quantity,
    [property: JsonRequired] string Unit,
    [property: JsonRequired] string TaxRate,
    [property: JsonRequired] string Remark,
    [property: JsonRequired] decimal? Height,
    [property: JsonRequired] bool Merged);

public sealed record ProjectApprover(string Label, Guid UserId);
public sealed class ProjectApprovalStep
{
    public string Label { get; set; } = "";
    public Guid UserId { get; set; }
    public string UserName { get; set; } = "";
    public string Status { get; set; } = "waiting";
    public string Opinion { get; set; } = "";
    public DateTimeOffset? DecidedAt { get; set; }
}
public sealed record ProjectEvent(DateTimeOffset Time, Guid UserId, string UserName, string Type, string Description)
{
    [JsonInclude, JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    internal ProjectStageChange? StageChange { get; init; }
}

internal sealed record ProjectStageChange(DateOnly Date, int Stage, string ProjectType, int[] Path, string? Result);
