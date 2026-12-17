using Microsoft.IO;

namespace Platform.Web.Shared;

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
