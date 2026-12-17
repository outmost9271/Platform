using System.Text.Json;

namespace Platform.Web.Infrastructure.Serialization;

internal static class JsonSerializerOptionsExtensions
{
    extension(JsonSerializerOptions options)
    {
        public void ConfigCustomSerializerOptions()
        {
            options.TypeInfoResolverChain.Insert(0, AppJsonSerializerContext.Default);
            options.Converters.Add(new DateTimeOffsetJsonConverter());
            options.Converters.Add(new IPAddressJsonConverter());
        }
    }
}
