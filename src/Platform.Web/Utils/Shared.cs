using System.Buffers;
using System.ComponentModel.DataAnnotations;
using System.Net;
using MemoryPack;
using Microsoft.AspNetCore.Mvc;
using Microsoft.IO;

namespace Platform.Web.Utils;

internal static class BufferHelper
{
    private const int DefaultBufferSize = 4096;
    private static readonly RecyclableMemoryStreamManager MemoryStreamManager = new();

    internal static Stream GetTempStream(long? bufferSize, string? tag = null) =>
        bufferSize switch
        {
            0 => MemoryStreamManager.GetStream(),
            null => MemoryStreamManager.GetStream(tag, DefaultBufferSize),
            <= 16 * 1024 * 1024 => MemoryStreamManager.GetStream(tag, (int)bufferSize),
            _ => File.Create(Path.GetTempFileName(), DefaultBufferSize, FileOptions.DeleteOnClose)
        };
}

/// <summary>
/// Request response
/// </summary>
/// <param name="Title">Response message</param>
/// <param name="Status">Status code</param>
public record RequestResponse(string Title, int Status = StatusCodes.Status400BadRequest)
{
    internal static IActionResult Result(string title, int status = StatusCodes.Status400BadRequest) =>
        new JsonResult(new RequestResponse(title, status)) { StatusCode = status };
}

/// <summary>
/// Request response
/// </summary>
/// <param name="Title">Response message</param>
/// <param name="Data">Data</param>
/// <param name="Status">Status code</param>
public record RequestResponse<T>(string Title, T Data, int Status = StatusCodes.Status400BadRequest);

/// <summary>
/// Data with modification time
/// </summary>
/// <param name="Data">Data</param>
/// <param name="LastModifiedTimeUtc">The last modified time</param>
/// <typeparam name="T"></typeparam>
[MemoryPackable]
public partial record DataWithModifiedTime<T>(T Data, DateTimeOffset LastModifiedTimeUtc);

/// <summary>
/// List response
/// </summary>
/// <typeparam name="T"></typeparam>
public class ArrayResponse<T>(T[] array, int? tot = null)
    where T : class
{
    /// <summary>
    /// Data
    /// </summary>
    [Required]
    public T[] Data { get; set; } = array;

    /// <summary>
    /// Data length
    /// </summary>
    [Required]
    public int Length
    {
        get => Data.Length;
    }

    /// <summary>
    /// Total length
    /// </summary>
    public int Total { get; set; } = tot ?? array.Length;
}

[AttributeUsage(AttributeTargets.Field | AttributeTargets.Property)]
public class IPAddressFormatter : MemoryPackCustomFormatterAttribute<IPAddress>, IMemoryPackFormatter<IPAddress>
{
    public void Serialize<TBufferWriter>(ref MemoryPackWriter<TBufferWriter> writer, scoped ref IPAddress? value)
        where TBufferWriter : IBufferWriter<byte>
    {
        if (value is null)
        {
            writer.WriteNullObjectHeader();
            return;
        }

        // Write object header
        writer.WriteObjectHeader(1);

        // Get the address bytes and write as byte array
        // IPv4: 4 bytes, IPv6: 16 bytes
        Span<byte> addressBytes = stackalloc byte[16];
        // false: only if the destination is not long enough
        value.TryWriteBytes(addressBytes, out var bytesWritten);
        writer.WriteSpan(addressBytes[..bytesWritten]);
    }

    public void Deserialize(ref MemoryPackReader reader, scoped ref IPAddress? value)
    {
        if (!reader.TryReadObjectHeader(out var count))
        {
            value = null;
            return;
        }

        if (count != 1)
        {
            MemoryPackSerializationException.ThrowInvalidPropertyCount(typeof(IPAddress), 1, count);
            return;
        }

        // Read the byte array
        var addressBytes = reader.ReadArray<byte>();

        if (addressBytes is null)
        {
            value = null;
            return;
        }

        // Construct IPAddress from bytes
        value = new IPAddress(addressBytes);
    }

    public override IMemoryPackFormatter<IPAddress> GetFormatter() => this;
}
