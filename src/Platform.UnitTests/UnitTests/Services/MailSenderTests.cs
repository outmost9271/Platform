using System.Globalization;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Platform.Web.Infrastructure.Configuration;
using Platform.Web.Infrastructure.Mail;
using Platform.Web.Shared;
using Xunit;

namespace Platform.UnitTests.UnitTests.Services;

public class MailSenderTests
{
    [Fact]
    public void InvalidSmtpConfiguration_ReturnsFalseWithoutSending()
    {
        var config = new EmailConfig
        {
            SenderAddress = "sender@example.local",
            Smtp = new SmtpConfig { Host = "127.0.0.1", Port = 1 }
        };
        using var sender = new MailSender(
            Options.Create(new AccountPolicy { EmailConfirmationRequired = false }),
            Options.Create(config),
            NullLogger<MailSender>.Instance);
        var localizer = new CulturedLocalizer<Web.Program>(CultureInfo.InvariantCulture);

        var result = sender.SendConfirmEmailUrl("user", "user@example.local", "https://example.invalid/verify",
            localizer, new TestOptionsSnapshot<GlobalConfig>(new GlobalConfig()));

        Assert.False(result);
    }

    private sealed class TestOptionsSnapshot<T>(T value) : IOptionsSnapshot<T> where T : class
    {
        public T Value { get; } = value;
        public T Get(string? name) => Value;
    }
}
