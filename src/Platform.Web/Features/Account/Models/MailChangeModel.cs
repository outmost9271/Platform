using System.ComponentModel.DataAnnotations;

namespace Platform.Web.Features.Account.Models;

/// <summary>
/// Email change
/// </summary>
public class MailChangeModel
{
    /// <summary>
    /// New email
    /// </summary>
    [Required(ErrorMessageResourceName = nameof(Resources.Program.Model_EmailRequired),
        ErrorMessageResourceType = typeof(Resources.Program))]
    [EmailAddress(ErrorMessageResourceName = nameof(Resources.Program.Model_EmailMalformed),
        ErrorMessageResourceType = typeof(Resources.Program))]
    public string NewMail { get; set; } = string.Empty;
}
