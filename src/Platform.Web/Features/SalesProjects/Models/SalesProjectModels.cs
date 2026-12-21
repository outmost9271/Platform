using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.SalesProjects.Models;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesProjectInput(
    [Required, StringLength(200)] string Name,
    Guid CustomerId, [Required, MinLength(1)] Guid[] ContactIds, Guid OwnerId,
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] long OpportunityAmount,
    [Required] string ProjectStatus, [Required] string ProjectType,
    [property: JsonRequired] DateOnly ExpectedSigningDate, Guid[]? ChannelIds = null)
{
    internal void Apply(SalesProject project, string[] contactNames, string[]? channelNames)
    {
        project.Name = Name.Trim();
        project.CustomerId = CustomerId;
        project.OwnerId = OwnerId;
        project.ContactIds = ContactIds;
        project.ContactNames = contactNames;
        if (channelNames is not null)
        {
            project.ChannelIds = ChannelIds ?? [];
            project.ChannelNames = channelNames;
        }
        project.OpportunityAmount = OpportunityAmount;
        project.ProjectStatus = ProjectStatus;
        project.ProjectType = ProjectType;
        project.ExpectedSigningDate = ExpectedSigningDate;
    }
}
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesProjectEdit(long Version, [Required] SalesProjectInput Input);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesAnalysisInput(
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] long Version,
    [Required] Dictionary<string, SalesAnalysisItemInput> Items);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesAnalysisItemInput([Required(AllowEmptyStrings = true)] string Text, [property: JsonRequired] bool Achieved);
internal sealed record SalesAnalysisModel(Guid ProjectId, long Version, bool CanEdit, bool Closed,
    string? UpdatedAt, string? UpdatedByName, Dictionary<string, ProjectAnalysisItem> Items,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] ProjectEvent? Event = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesFollowUpInput(long Version, DateOnly Date,
    [Required, StringLength(4000)] string Content, [StringLength(4000)] string? NextPlan = null,
    Guid[]? ContactIds = null, SalesFollowUpChannelInput[]? Channels = null);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesFollowUpChannelInput(Guid ChannelId, [Required, MinLength(1)] Guid[] ContactIds);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesStageInput(long Version, int Stage, Dictionary<string, string> Fields, List<string> CompletedTasks,
    [StringLength(4000)] string? Requirement = null, [StringLength(2000)] string? Budget = null);
public sealed record SalesLeadInput(
    [Required, StringLength(200)] string Name,
    Guid CustomerId, Guid OwnerId,
    [Required, StringLength(4000, MinimumLength = 1)] string Requirement,
    [Required, StringLength(2000, MinimumLength = 1)] string Budget,
    DateOnly ExpectedDate);
public sealed record SalesVersionInput(long Version);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesRollbackInput(long Version, int TargetStage);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesCostSheetInput(
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] long Version,
    [Required] SalesCostLineInput[] Lines, [Required(AllowEmptyStrings = true), StringLength(4000)] string Note);
// Require an explicit price even on a free line, without changing quote request binding.
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
[JsonNumberHandling(JsonNumberHandling.Strict)]
public readonly record struct SalesCostLineInput(string Name, string Specification, decimal Quantity, string Unit,
    [property: JsonRequired] decimal UnitPrice);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesQuoteInput(long Version, List<ProjectQuoteLine> Lines, [StringLength(4000)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesDecisionInput(long Version, [property: JsonRequired] int Step,
    [property: JsonRequired] bool Approve, [StringLength(2000)] string Opinion);
public sealed record SalesCompletionInput(long Version, string Result, DateOnly Date, [Required, StringLength(500)] string Note);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesQuoteSubmitInput(
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] long Version,
    [property: JsonRequired, JsonNumberHandling(JsonNumberHandling.Strict)] long ApprovalVersion);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record SalesConfigurationInput(long Version, List<ProjectApprovalRoute> Routes, Guid? DefaultRouteId,
    List<ProjectApprovalAssignment> Assignments);
