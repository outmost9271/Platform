using System.Net.Http.Headers;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;

namespace Platform.IntegrationTests.Base;

public static class TestFiles
{
    public static readonly byte[] Png1X1 = CreatePng();

    private static byte[] CreatePng()
    {
        using var image = new Image<Rgba32>(1, 1);
        image[0, 0] = new Rgba32(0, 191, 165, 255);
        using var stream = new MemoryStream();
        image.SaveAsPng(stream);
        return stream.ToArray();
    }

    public static MultipartFormDataContent CreatePngUpload(string fileName = "pixel.png", string formName = "files") =>
        CreateUpload(Png1X1, fileName, "image/png", formName);

    public static MultipartFormDataContent CreateUpload(byte[] bytes, string fileName, string contentType,
        string formName = "files")
    {
        var content = new MultipartFormDataContent();
        var file = new ByteArrayContent(bytes);
        file.Headers.ContentType = new MediaTypeHeaderValue(contentType);
        content.Add(file, formName, fileName);
        return content;
    }
}
