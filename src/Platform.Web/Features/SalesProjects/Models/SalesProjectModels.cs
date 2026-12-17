using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.SalesProjects.Models;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public record SalesProjectInput(
    [Required, StringLength(200)] string Name,
    Guid CustomerId, Guid ContactId, Guid OwnerId, decimal? OpportunityAmount = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesProjectBasicInput(
    [Required, StringLength(200)] string Name,
    Guid CustomerId, Guid ContactId, Guid OwnerId, DateOnly? ExpectedDate = null, decimal? OpportunityAmount = null)
    : SalesProjectInput(Name, CustomerId, ContactId, OwnerId, OpportunityAmount);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesProjectEdit(long Version, [Required] SalesProjectBasicInput Input);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesFollowUpInput(long Version, DateOnly Date,
    [Required, StringLength(4000)] string Content, [StringLength(4000)] string? NextPlan = null);
public sealed record SalesStageInput(long Version, int Stage, Dictionary<string, string> Fields, List<string> CompletedTasks,
    [StringLength(4000)] string? Requirement = null, [StringLength(2000)] string? Budget = null, DateOnly? ExpectedDate = null);
public sealed record SalesLeadInput(
    [Required, StringLength(200)] string Name,
    Guid CustomerId, Guid OwnerId,
    [Required, StringLength(4000, MinimumLength = 1)] string Requirement,
    [Required, StringLength(2000, MinimumLength = 1)] string Budget,
    DateOnly ExpectedDate);
public sealed record SalesVersionInput(long Version);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesRollbackInput(long Version, int TargetStage);
public sealed record SalesQuoteInput(long Version, List<ProjectQuoteLine> Lines, [StringLength(4000)] string Note);
public sealed record SalesDecisionInput(long Version, int Revision, int Step, bool Approve, [StringLength(2000)] string Opinion);
public sealed record SalesCompletionInput(long Version, string Result, DateOnly Date, [Required, StringLength(500)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesQuoteSubmitInput(long Version, long? ApprovalVersion = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesConfigurationInput(long Version, List<ProjectApprovalRoute> Routes, Guid? DefaultRouteId,
    List<ProjectApprovalAssignment> Assignments);
