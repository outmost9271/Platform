using System.Net;

namespace Platform.Web.Infrastructure.Configuration;

public static class IPAddressExtensions
{
    extension(string? host)
    {
        public IPAddress[] ResolveIP() =>
            !string.IsNullOrWhiteSpace(host)
                ? Dns.GetHostAddresses(host)
                : [];
    }
}
