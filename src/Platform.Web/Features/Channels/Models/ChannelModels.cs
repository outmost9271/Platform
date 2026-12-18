using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.Channels.Models;

public sealed record ChannelInput(
    [Required, StringLength(Channel.MaxNameLength)] string FullName,
    [Required, StringLength(32)] string ChannelType,
    [StringLength(Channel.MaxScaleLength)] string? Scale = null,
    [StringLength(Channel.MaxVendorsLength)] string? MainVendors = null,
    [StringLength(Channel.MaxCooperationLength)] string? CooperationNeeds = null,
    [StringLength(Channel.MaxCooperationLength)] string? CooperationOpportunities = null,
    [StringLength(Channel.MaxCooperationLength)] string? CooperationRecognition = null) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (!Channel.IsValidType(ChannelType?.Trim()))
            yield return new ValidationResult("Select a valid channel type.", [nameof(ChannelType)]);
        if (new[] { FullName, Scale, MainVendors, CooperationNeeds, CooperationOpportunities, CooperationRecognition }
            .Any(value => value?.Contains('\0') == true))
            yield return new ValidationResult("Channel fields must not contain null characters.");
    }

    public Channel ToChannel() => new()
    {
        FullName = FullName.Trim(),
        ChannelType = ChannelType.Trim(),
        Scale = Clean(Scale),
        MainVendors = Clean(MainVendors),
        CooperationNeeds = Clean(CooperationNeeds),
        CooperationOpportunities = Clean(CooperationOpportunities),
        CooperationRecognition = Clean(CooperationRecognition)
    };

    private static string? Clean(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();
}

public sealed record ChannelModel(Guid Id, string FullName, string ChannelType, string? Scale, string? MainVendors,
    string? CooperationNeeds, string? CooperationOpportunities, string? CooperationRecognition)
{
    public static ChannelModel FromChannel(Channel channel) => new(channel.Id, channel.FullName, channel.ChannelType,
        channel.Scale, channel.MainVendors, channel.CooperationNeeds, channel.CooperationOpportunities, channel.CooperationRecognition);
}

public sealed record ChannelListModel(ChannelModel[] Items, int Total, string RequestToken);
public sealed record ChannelOptionModel(Guid Id, string FullName);

public sealed record ChannelContactModel(Guid Id, Guid ChannelId, string Name, string[] Phones,
    string? Salutation, string? Position, string? Notes, string? Gender, bool? IsEmployed, string[] Emails, string? Attitude)
{
    public static ChannelContactModel FromContact(ChannelContact contact) => new(contact.Id, contact.ChannelId,
        contact.Name, contact.Phones, contact.Salutation, contact.Position, contact.Notes,
        contact.Gender, contact.IsEmployed, contact.Emails, contact.Attitude);
}

public sealed record ChannelContactsModel(ChannelContactModel[] Items, int Total, int Page, string RequestToken);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ChannelFollowUpInput(DateOnly Date,
    [Required, StringLength(ChannelFollowUp.MaxContentLength)] string Content) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        // Npgsql maps the two sentinel dates to PostgreSQL infinities.
        if (Date == DateOnly.MinValue || Date == DateOnly.MaxValue)
            yield return new ValidationResult("Enter a valid follow-up date.", [nameof(Date)]);
        if (Content?.Contains('\0') == true)
            yield return new ValidationResult("Content must not contain null characters.", [nameof(Content)]);
    }
}

public sealed record ChannelFollowUpModel(Guid Id, DateOnly Date, Guid UserId, string UserName, string Content,
    DateTimeOffset CreatedAt)
{
    public static ChannelFollowUpModel FromFollowUp(ChannelFollowUp followUp) => new(followUp.Id, followUp.Date,
        followUp.UserId, followUp.UserName, followUp.Content, followUp.CreatedAt);
}

public sealed record ChannelFollowUpsModel(Guid ChannelId, string FullName, ChannelFollowUpModel[] Items, string RequestToken);
