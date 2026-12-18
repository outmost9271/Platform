using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;

namespace Platform.Web.Features.SalesProjects.Models;

// A project is a transaction boundary: stages, quote revisions and audit events are
// persisted together. Queryable identity/ownership/state fields remain relational.
public sealed class SalesProject
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    [MaxLength(40)] public string Code { get; set; } = "XM" + Guid.NewGuid().ToString("N")[..12].ToUpperInvariant();
    [MaxLength(200)] public string Name { get; set; } = "";
    public Guid CustomerId { get; set; }
    // Snapshot, not a foreign key: deleting a customer contact must not change project history.
    public Guid? ContactId { get; set; }
    [MaxLength(100)] public string? ContactName { get; set; }
    public Guid OwnerId { get; set; }
    public Guid? LeadId { get; set; }
    [Precision(12, 2)] public decimal OpportunityAmount { get; set; }
    // Persist the route separately so assigning a type to a legacy project cannot skip saved stages.
    public bool IsSimplified { get; set; }
    public int Stage { get; set; } = 1;
    [MaxLength(16)] public string Result { get; set; } = "open";
    [MaxLength(16)] public string? ProjectStatus { get; set; }
    [MaxLength(16)] public string? ProjectType { get; set; }
    public DateOnly? ExpectedSigningDate { get; set; }
    public DateOnly? CompletedDate { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public long Version { get; set; } = 1;
    public string Content { get; set; } = "{}";
    public ProjectContent Read() => JsonSerializer.Deserialize<ProjectContent>(Content, ProjectJson.Options)!;
    public void Write(ProjectContent content) => Content = JsonSerializer.Serialize(content, ProjectJson.Options);

    // Analysis only appends history. Do not deserialize and rewrite unrelated or legacy workflow data.
    internal void AppendEvent(ProjectEvent entry)
    {
        var content = JsonNode.Parse(Content)!.AsObject();
        var events = content["events"] ??= new JsonArray();
        events.AsArray().Add(JsonSerializer.SerializeToNode(entry, ProjectJson.Options));
        Content = content.ToJsonString(ProjectJson.Options);
    }
}

public sealed class SalesProjectAnalysis
{
    public Guid ProjectId { get; set; }
    public long Version { get; set; }
    public string Content { get; set; } = "{}";
    internal ProjectAnalysisData Read() => JsonSerializer.Deserialize<ProjectAnalysisData>(Content, ProjectJson.Options)!;
    internal void Write(ProjectAnalysisData data) => Content = JsonSerializer.Serialize(data, ProjectJson.Options);
}

internal sealed record ProjectAnalysisData(string UpdatedAt, string UpdatedByName, Dictionary<string, ProjectAnalysisItem> Items);
internal sealed record ProjectAnalysisItem(string Text, bool Achieved, string UpdatedAt, string UpdatedByName);

public sealed class SalesLead
{
    public Guid Id { get; set; } = Guid.CreateVersion7();
    [MaxLength(40)] public string Code { get; set; } = "XS" + Guid.NewGuid().ToString("N")[..12].ToUpperInvariant();
    [MaxLength(200)] public string Name { get; set; } = "";
    public Guid CustomerId { get; set; }
    public Guid OwnerId { get; set; }
    [MaxLength(4000)] public string Requirement { get; set; } = "";
    [MaxLength(2000)] public string Budget { get; set; } = "";
    public DateOnly ExpectedDate { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class SalesApprovalConfiguration
{
    public int Id { get; set; } = 1;
    public long Version { get; set; } = 1;
    public string Content { get; set; } = "[]";

    // Legacy arrays have no identifier. Reading them must not change the configuration version.
    private static readonly Guid _legacyRouteId = new("f25da36c-8dfa-4606-88c1-752ef09d8717");
    internal ProjectApprovalSettings Read()
    {
        if (!Content.AsSpan().TrimStart().StartsWith("["))
            return JsonSerializer.Deserialize<ProjectApprovalSettings>(Content, ProjectJson.Options)!;
        var steps = JsonSerializer.Deserialize<List<ProjectApprover>>(Content, ProjectJson.Options)!;
        return steps.Count == 0 ? new([], null, []) : new([new(_legacyRouteId, "默认审批路线", steps)], _legacyRouteId, []);
    }

    internal void Write(ProjectApprovalSettings settings) => Content = JsonSerializer.Serialize(settings, ProjectJson.Options);
}

public sealed record ProjectApprovalRoute(Guid Id, string Name, List<ProjectApprover> Steps);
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
    public List<ProjectFollowUp> FollowUps { get; set; } = [];
    public List<ProjectQuote> Quotes { get; set; } = [];
    public List<ProjectEvent> Events { get; set; } = [];
    public string CompletionNote { get; set; } = "";
    public Guid? CompletedBy { get; set; }
}

public sealed record ProjectFollowUp(Guid Id, DateOnly Date, string Content, string NextPlan,
    Guid UserId, string UserName, DateTimeOffset CreatedAt);

public sealed class ProjectStageData
{
    public Dictionary<string, string> Fields { get; set; } = new();
    public List<string> CompletedTasks { get; set; } = [];
}

public sealed class ProjectQuote
{
    public int Revision { get; set; }
    public string Status { get; set; } = "draft";
    public string Note { get; set; } = "";
    public List<ProjectQuoteLine> Lines { get; set; } = [];
    public decimal Total { get; set; }
    public Guid? SubmittedBy { get; set; }
    public DateTimeOffset? SubmittedAt { get; set; }
    public string CustomerName { get; set; } = "";
    public Guid? ApprovalRouteId { get; set; }
    public string? ApprovalRouteName { get; set; }
    public List<ProjectApprovalStep> Steps { get; set; } = [];
}

public sealed record ProjectQuoteLine(string Name, string Specification, decimal Quantity, string Unit, decimal UnitPrice);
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
public sealed record ProjectEvent(DateTimeOffset Time, Guid UserId, string UserName, string Type, string Description);
