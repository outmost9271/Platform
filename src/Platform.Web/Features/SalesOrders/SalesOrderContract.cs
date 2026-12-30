namespace Platform.Web.Features.SalesOrders;

internal sealed record SalesOrderContract(string Id, string Name, long Size, string Sha256)
{
    internal static bool IsHexId(string? value) => value is { Length: 64 } && value.All(char.IsAsciiHexDigitLower);

    internal static bool ValidName(string? name) => !string.IsNullOrWhiteSpace(name) && name.Length <= 512 &&
        name.Trim() is not ("." or "..") && name.IndexOfAny(['/', '\\', ':']) < 0 &&
        !name.Any(c => char.IsControl(c) || c is '\u061c' or '\u200e' or '\u200f' or >= '\u202a' and <= '\u202e' or >= '\u2066' and <= '\u2069');

    // Id binds the CRM-declared size. A JPEG served by the download endpoint may have
    // a different byte count; the stored Size is always the verified download size.
    internal bool AcceptsLength(long actual) => actual is > 0 and <= 64 * 1024 * 1024 &&
        (actual == Size || Name.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase) || Name.EndsWith(".jpeg", StringComparison.OrdinalIgnoreCase));

    internal bool IsValid => IsHexId(Id) && IsHexId(Sha256) && Id != Sha256 && Size > 0 && ValidName(Name);

    internal static string StorageKey(string sha256)
    {
        if (!IsHexId(sha256)) throw new ArgumentException("Invalid SHA-256 digest.", nameof(sha256));
        return $"private/sales-order-contracts/{sha256[..2]}/{sha256}";
    }
}
