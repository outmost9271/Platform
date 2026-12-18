using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Platform.Web.Features.Channels.Models;

namespace Platform.Web.Features.Customers.Models;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CustomerFollowUpInput(DateOnly Date,
    [Required, StringLength(CustomerFollowUp.MaxContentLength)] string Content,
    [Required] string FollowUpType,
    [StringLength(CustomerFollowUp.MaxContentLength)] string? NextPlan = null) : IValidatableObject
{
    private readonly bool _contactIdsSet, _channelIdsSet;

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Guid[]? ContactIds { get; init { field = value; _contactIdsSet = true; } }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Guid[]? ChannelIds { get; init { field = value; _channelIdsSet = true; } }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Date == DateOnly.MinValue || Date == DateOnly.MaxValue)
            yield return new ValidationResult("Enter a valid follow-up date.", [nameof(Date)]);
        switch (FollowUpType)
        {
            case CustomerFollowUp.OpportunitySource:
                if (_contactIdsSet || (_channelIdsSet && ChannelIds is null))
                    yield return new ValidationResult("Only a channel ID array is allowed for opportunity sources.", [nameof(ChannelIds)]);
                break;
            case CustomerFollowUp.KeyContactBreakthrough:
                if (_channelIdsSet || ContactIds is not { Length: > 0 })
                    yield return new ValidationResult("Select at least one contact and no channels.", [nameof(ContactIds)]);
                break;
            default:
                yield return new ValidationResult("Select a valid follow-up type.", [nameof(FollowUpType)]);
                break;
        }
        if (Content?.Contains('\0') == true)
            yield return new ValidationResult("Content must not contain null characters.", [nameof(Content)]);
        if (NextPlan?.Contains('\0') == true)
            yield return new ValidationResult("Next plan must not contain null characters.", [nameof(NextPlan)]);
    }
}

public sealed record CustomerFollowUpContactSnapshot(Guid Id, string Name);

public sealed record CustomerFollowUpModel(Guid Id, DateOnly Date, string? FollowUpType,
    CustomerFollowUpContactSnapshot[] Contacts, ChannelOptionModel[]? Channels,
    string Content, string? NextPlan, string AuthorName, DateTimeOffset CreatedAt,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] Guid? ContactId,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? ContactName,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Method)
{
    public static CustomerFollowUpModel FromFollowUp(CustomerFollowUp entry, bool canReadChannels)
    {
        CustomerFollowUpContactSnapshot[] contacts = [];
        ChannelOptionModel[]? channels = canReadChannels ? [] : null;
        if (entry.FollowUpType == CustomerFollowUp.KeyContactBreakthrough)
            contacts = [.. entry.TargetIds.Zip(entry.TargetNames, (id, name) => new CustomerFollowUpContactSnapshot(id, name))];
        else if (canReadChannels && entry.FollowUpType == CustomerFollowUp.OpportunitySource)
            channels = [.. entry.TargetIds.Zip(entry.TargetNames, (id, name) => new ChannelOptionModel(id, name))];
        return new(entry.Id, entry.Date, entry.FollowUpType, contacts, channels, entry.Content, entry.NextPlan,
            entry.AuthorName, entry.CreatedAt, entry.ContactId, entry.ContactName, entry.Method);
    }
}

public sealed record CustomerFollowUpsModel(CustomerFollowUpModel[] Items, int Total, int Page);
public sealed record CustomerFollowUpContactModel(Guid Id, string Name, string? Position);
