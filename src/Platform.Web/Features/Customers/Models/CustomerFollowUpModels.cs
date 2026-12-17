using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace Platform.Web.Features.Customers.Models;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record CustomerFollowUpInput(DateOnly Date,
    [Required, StringLength(CustomerFollowUp.MaxContentLength)] string Content,
    Guid? ContactId = null, string? Method = null,
    [StringLength(CustomerFollowUp.MaxContentLength)] string? NextPlan = null) : IValidatableObject
{
    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (Date == DateOnly.MinValue || Date == DateOnly.MaxValue)
            yield return new ValidationResult("Enter a valid follow-up date.", [nameof(Date)]);
        if (Method is not (null or "phone" or "wechat" or "visit" or "other"))
            yield return new ValidationResult("Select a valid follow-up method.", [nameof(Method)]);
        if (Content?.Contains('\0') == true)
            yield return new ValidationResult("Content must not contain null characters.", [nameof(Content)]);
        if (NextPlan?.Contains('\0') == true)
            yield return new ValidationResult("Next plan must not contain null characters.", [nameof(NextPlan)]);
    }
}

public sealed record CustomerFollowUpModel(Guid Id, DateOnly Date, Guid? ContactId, string? ContactName, string? Method,
    string Content, string? NextPlan, string AuthorName, DateTimeOffset CreatedAt)
{
    public static CustomerFollowUpModel FromFollowUp(CustomerFollowUp entry) => new(entry.Id, entry.Date, entry.ContactId,
        entry.ContactName, entry.Method, entry.Content, entry.NextPlan, entry.AuthorName, entry.CreatedAt);
}

public sealed record CustomerFollowUpsModel(CustomerFollowUpModel[] Items, int Total, int Page);
public sealed record CustomerFollowUpContactModel(Guid Id, string Name, string? Position);
