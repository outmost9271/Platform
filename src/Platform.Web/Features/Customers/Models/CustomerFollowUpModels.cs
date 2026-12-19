using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.Customers.Models;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CustomerFollowUpChannelInput(Guid ChannelId, Guid ContactId);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CustomerFollowUpInput(DateOnly Date,
    [Required, StringLength(CustomerFollowUp.MaxContentLength)] string Content,
    [Required] string FollowUpType,
    [StringLength(CustomerFollowUp.MaxContentLength)] string? NextPlan = null) : IValidatableObject
{
    private readonly bool _contactIdsSet, _channelsSet;

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public Guid[]? ContactIds { get; init { field = value; _contactIdsSet = true; } }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public CustomerFollowUpChannelInput[]? Channels { get; init { field = value; _channelsSet = true; } }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Date == DateOnly.MinValue || Date == DateOnly.MaxValue)
            yield return new ValidationResult("Enter a valid follow-up date.", [nameof(Date)]);
        if ((_contactIdsSet && ContactIds is null) || ContactIds is { } ids &&
            (ids.Contains(Guid.Empty) || ids.Distinct().Count() != ids.Length))
            yield return new ValidationResult("Select valid customer contacts without duplicates.", [nameof(ContactIds)]);
        switch (FollowUpType)
        {
            case CustomerFollowUp.OpportunitySource:
                if (ContactIds is not { Length: > 0 } && Channels is not { Length: > 0 })
                    yield return new ValidationResult("Select at least one customer contact or channel.", [nameof(ContactIds), nameof(Channels)]);
                if ((_channelsSet && Channels is null) || Channels is { } channels &&
                    (channels.Any(c => c is null || c.ChannelId == Guid.Empty || c.ContactId == Guid.Empty) ||
                     channels.DistinctBy(c => c.ChannelId).Count() != channels.Length))
                    yield return new ValidationResult("Select exactly one contact per distinct channel.", [nameof(Channels)]);
                break;
            case CustomerFollowUp.KeyContactBreakthrough:
                if (_channelsSet || ContactIds is not { Length: > 0 })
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
public sealed record CustomerFollowUpChannelSnapshot(Guid Id, string FullName, CustomerFollowUpContactSnapshot Contact);

public sealed record CustomerFollowUpModel(Guid Id, DateOnly Date, string FollowUpType,
    CustomerFollowUpContactSnapshot[] Contacts, CustomerFollowUpChannelSnapshot[]? Channels,
    string Content, string? NextPlan, string AuthorName, DateTimeOffset CreatedAt)
{
    public static CustomerFollowUpModel FromFollowUp(CustomerFollowUp entry, bool canReadChannels)
    {
        var contacts = entry.ContactIds.Select((id, i) => new CustomerFollowUpContactSnapshot(id, entry.ContactNames[i])).ToArray();
        var channels = canReadChannels ? entry.ChannelIds.Select((id, i) => new CustomerFollowUpChannelSnapshot(
            id, entry.ChannelNames[i], new(entry.ChannelContactIds[i], entry.ChannelContactNames[i]))).ToArray() : null;
        return new(entry.Id, entry.Date, entry.FollowUpType, contacts, channels, entry.Content, entry.NextPlan,
            entry.AuthorName, entry.CreatedAt);
    }
}

public sealed record CustomerFollowUpsModel(CustomerFollowUpModel[] Items, int Total, int Page);
public sealed record CustomerFollowUpContactModel(Guid Id, string Name, string? Position);
public sealed record CustomerFollowUpChannelOption(Guid Id, string FullName, CustomerFollowUpContactModel[] Contacts);
public sealed record CustomerFollowUpOptionsModel(Guid CustomerId, CustomerFollowUpContactModel[] Contacts,
    CustomerFollowUpChannelOption[]? Channels);
