namespace Platform.Web.Features.SalesOrders;

internal sealed record SalesOrderContract(string Id, string Name, long Size, string Sha256)
{
    internal static bool IsHexId(string? value) => value is { Length: 64 } && value.All(char.IsAsciiHexDigitLower);

    internal bool IsValid => IsHexId(Id) && IsHexId(Sha256) && Id != Sha256 && Size > 0 &&
        !string.IsNullOrWhiteSpace(Name) && Name.Trim() is not ("." or "..") &&
        Name.IndexOfAny(['/', '\\', ':']) < 0 && !Name.Any(char.IsControl);

    internal static string StorageKey(string sha256)
    {
        if (!IsHexId(sha256)) throw new ArgumentException("Invalid SHA-256 digest.", nameof(sha256));
        return $"private/sales-order-contracts/{sha256[..2]}/{sha256}";
    }
}
