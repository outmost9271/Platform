using System.ComponentModel.DataAnnotations;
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
