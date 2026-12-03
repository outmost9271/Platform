using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization;
using Platform.Web.Models.Internal;
using Platform.Web.Models.Request.Account;
using Platform.Web.Models.Request.Admin;
using Platform.Web.Models.Request.Info;
using Namotion.Reflection;
using NJsonSchema;
using NJsonSchema.Generation;
using NJsonSchema.Generation.TypeMappers;

namespace Platform.Web.Utils;

[JsonSerializable(typeof(int))]
[JsonSerializable(typeof(string))]
[JsonSerializable(typeof(TaskStatus))]
[JsonSerializable(typeof(List<string>))]
[JsonSerializable(typeof(HashSet<string>))]
[JsonSerializable(typeof(RequestResponse))]
[JsonSerializable(typeof(RequestResponse<RegisterStatus>))]
[JsonSerializable(typeof(RequestResponse<bool>))]
[JsonSerializable(typeof(ProfileUserInfoModel))]
[JsonSerializable(typeof(ConfigEditModel))]
[JsonSerializable(typeof(ArrayResponse<UserInfoModel>))]
[JsonSerializable(typeof(LogMessageModel[]))]
[JsonSerializable(typeof(ArrayResponse<LocalFile>))]
[JsonSerializable(typeof(List<LocalFile>))]
[JsonSerializable(typeof(PostDetailModel))]
[JsonSerializable(typeof(PostInfoModel[]))]
[JsonSerializable(typeof(ClientConfig))]
[JsonSerializable(typeof(ClientCaptchaInfoModel))]
[JsonSerializable(typeof(ApiToken))]
[JsonSerializable(typeof(ApiTokenResponse))]
[JsonSerializable(typeof(ApiToken[]))]
internal sealed partial class AppJsonSerializerContext : JsonSerializerContext;

public class DateTimeOffsetJsonConverter : JsonConverter<DateTimeOffset>
{
    public override DateTimeOffset Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options) =>
        reader.TokenType == JsonTokenType.Number
            ? DateTimeOffset.FromUnixTimeMilliseconds(reader.GetInt64())
            : reader.GetDateTimeOffset();

    public override void Write(Utf8JsonWriter writer, DateTimeOffset value, JsonSerializerOptions options) =>
        writer.WriteNumberValue(value.ToUnixTimeMilliseconds());
}

public class IPAddressJsonConverter : JsonConverter<IPAddress>
{
    public override IPAddress Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        var str = reader.GetString();
        if (str == null || !IPAddress.TryParse(str, out var address))
            return IPAddress.Any;

        return address;
    }

    public override void Write(Utf8JsonWriter writer, IPAddress value, JsonSerializerOptions options) =>
        writer.WriteStringValue(value.ToString());
}

public class OpenApiDateTimeOffsetToUIntMapper : ITypeMapper
{
    public void GenerateSchema(JsonSchema schema, TypeMapperContext context)
    {
        schema.Type = JsonObjectType.Integer;
        schema.Format = JsonFormatStrings.ULong;
    }

    public Type MappedType => typeof(DateTimeOffset);

    public bool UseReference => false;
}

public class OpenApiIPAddressToStringMapper : ITypeMapper
{
    public void GenerateSchema(JsonSchema schema, TypeMapperContext context) =>
        schema.Type = JsonObjectType.String;

    public Type MappedType => typeof(IPAddress);

    public bool UseReference => false;
}

// wait for https://github.com/RicoSuter/NJsonSchema/issues/1741
internal class GenericsSystemTextJsonReflectionService : SystemTextJsonReflectionService
{
    private static bool HasStringEnumConverter(ContextualType contextualType)
    {
        dynamic? jsonConverterAttribute = contextualType
            .GetContextOrTypeAttributes(true)?
            .FirstOrDefault(a => a.GetType().Name == "JsonConverterAttribute");

        if (jsonConverterAttribute == null ||
            !ObjectExtensions.HasProperty(jsonConverterAttribute, "ConverterType"))
            return false;

        if (jsonConverterAttribute?.ConverterType is Type converterType)
            return converterType.IsAssignableToTypeName("StringEnumConverter", TypeNameStyle.Name) ||
                   converterType.IsAssignableToTypeName("JsonStringEnumConverter`1", TypeNameStyle.Name) ||
                   converterType.IsAssignableToTypeName("System.Text.Json.Serialization.JsonStringEnumConverter",
                       TypeNameStyle.FullName);

        return false;
    }

    public override bool IsStringEnum(ContextualType contextualType, SystemTextJsonSchemaGeneratorSettings settings)
        => contextualType.TypeInfo.IsEnum && HasStringEnumConverter(contextualType);
}
