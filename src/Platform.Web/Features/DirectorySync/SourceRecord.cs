using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.Suppliers.Models;

namespace Platform.Web.Features.DirectorySync;

// Only the listed fields belong to the feed. In particular, CRM life_status is NOT
// a business registration status; local aliases, salutations and notes on suppliers stay local.
internal sealed class SourceRecord(FxSnapshot snapshot, string api, string kind, JsonElement row)
{
    public string Kind => kind;
    public string Id => row.GetProperty("_id").GetString()!;
    public string? Code => Text(kind == "customer" ? "account_no" : "supplier_id");
    public string Name => Text("name") ?? "";
    public string? ChannelSourceId => Text("channel_company_name__c");
    public string? Parent => Text(kind == "customerContact" ? "account_id" : "channel_name__c");
    public DateTimeOffset? Modified => Timestamp("last_modified_time");
    public DateTimeOffset Created => Timestamp("create_time") ?? DateTimeOffset.UtcNow;
    public Dictionary<string, object?> Values { get; } = [];
    public List<string> Warnings { get; } = [];
    public List<FieldChange> Exceptions { get; } = [];
    public string? Problem { get; private set; }
    public string? Exclusion => Text("life_status") switch
    {
        "invalid" => "源档已作废",
        "ineffective" => "源档未生效",
        "under_review" => "源档审核中",
        "in_change" => "源档变更中",
        "normal" when kind == "supplier" && Text("is_enable") != "1" => "供应商停用或未确认启用",
        "normal" => null,
        _ => "源档状态未知"
    };

    public string Digest() => Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(
        JsonSerializer.SerializeToUtf8Bytes(row.EnumerateObject().OrderBy(x => x.Name, StringComparer.Ordinal)
            .ToDictionary(x => x.Name, x => x.Value))));

    private DateTimeOffset? Timestamp(string key) => long.TryParse(Text(key), out var t) && t is > 0 and <= 253402300799999
        ? DateTimeOffset.FromUnixTimeMilliseconds(t) : null;

    private string? Text(string key)
    {
        if (!row.TryGetProperty(key, out var value) || value.ValueKind == JsonValueKind.Null) return null;
        if (value.ValueKind is JsonValueKind.Object or JsonValueKind.Array)
            throw new SyncGuardException($"{api}.{key} 返回了非标量，已停止以防错误覆盖");
        var text = value.ToString().Trim();
        if (text.Contains('\0')) throw new SyncGuardException($"{api}.{key} 含非法空字符");
        return text.Length == 0 ? null : text;
    }

    private void ExceptionValue(string label, string? value, string reason)
    {
        Warnings.Add(reason);
        Exceptions.Add(new FieldChange("源值：" + label, null, value));
    }

    private string? Option(string key)
    {
        var code = Text(key);
        if (code == null) return null;
        var label = snapshot.Options.GetValueOrDefault(api)?.GetValueOrDefault(key)?.GetValueOrDefault(code);
        if (!string.IsNullOrEmpty(label)) return label;
        ExceptionValue(key, code, $"{key} 选项未识别，保留原码");
        return code;
    }

    private void Put(string key, string? value, int max)
    {
        if (value?.Length > max)
        {
            ExceptionValue(key, value, $"{key} 超过 {max} 字，未覆盖该字段");
            return;
        }
        Values[key] = value;
    }

    public void Map(IReadOnlyDictionary<string, string> vendors)
    {
        var contact = kind is "customerContact" or "channelContact";
        if (Name.Length == 0 || Name.Length > (contact ? 100 : 200))
        {
            Problem = "名称缺失或超过目标长度";
            return;
        }
        Values[contact ? "Name" : "FullName"] = Name;
        switch (kind)
        {
            case "customer":
                Put(nameof(Customer.CreditCode), Text("uniform_social_credit_code"), 64);
                Put(nameof(Customer.Address), Text("address"), 500);
                Put(nameof(Customer.Notes), Text("remark"), 2000);
                var industries = new[] { Option("field_yJ93d__c"), Option("secondary_industry1__c") };
                var industry = string.Join(" / ", industries.Where(x => x != null));
                Put(nameof(Customer.Industry), industry.Length > 0 ? industry : null, 200);
                break;
            case "supplier":
                Put(nameof(Supplier.Address), Text("address"), 500);
                Put(nameof(Supplier.Phone), Text("tel"), 100);
                Put(nameof(Supplier.Email), Text("email"), 254);
                Put(nameof(Supplier.Website), Text("url"), 500);
                break;
            case "channel":
                var type = Text("channel_type__c");
                Values[nameof(Channel.ChannelType)] = ChannelType(type);
                if (type == null) Warnings.Add("源渠道类型为空，标记为未分类");
                else if (ChannelType(type) == "Other") ExceptionValue("渠道类型", type, "历史类型按其他保留");
                Put(nameof(Channel.Scale), Text("multi_line_text__c"), Channel.MaxScaleLength);
                Put(nameof(Channel.CooperationNeeds), Text("cooperation_demand__c"), 2000);
                Put(nameof(Channel.CooperationOpportunities), Text("cooperation_focus__c"), 2000);
                Put(nameof(Channel.CooperationRecognition), Text("collaboration_confirmation__c"), 2000);
                var refs = row.TryGetProperty("main_partner1__c", out var v) && v.ValueKind != JsonValueKind.Null
                    ? v.EnumerateArray().Select(x => x.GetString()!).Distinct().ToArray() : [];
                if (refs.Any(id => !vendors.ContainsKey(id)))
                    ExceptionValue("主要合作厂商", string.Join('、', refs), "厂商引用未完全解析，未覆盖该字段");
                else Put(nameof(Channel.MainVendors), refs.Length == 0 ? null : string.Join("、", refs.Select(id => vendors[id])), 1000);
                break;
            default: Contact(kind == "customerContact"); break;
        }
    }

    internal static string ChannelType(string? source) => source switch
    {
        "1" => "Core", "2" => "HighValue", "5" => "Standard", "option_no_value__c" => "NoValue",
        null => "Unspecified", _ => "Other"
    };

    private void Contact(bool customer)
    {
        Put(nameof(ContactRecord.Position), Text(customer ? "job_title" : "position__c"), 100);
        if (customer) Put(nameof(ContactRecord.Notes), Text("remark"), 1000);
        Put(nameof(ContactRecord.Attitude), customer ? Option("customer_attitude_level__c") : Text("customer_attitude_level__c"), 1000);
        var gender = Option(customer ? "gender" : "gender__c");
        if (gender is not (null or "男" or "女")) ExceptionValue("性别", gender, "性别不在选项中");
        else Values[nameof(ContactRecord.Gender)] = gender switch { "男" => "male", "女" => "female", _ => null };
        var employed = Option("is_employed__c");
        if (employed is not (null or "是" or "否")) ExceptionValue("在职", employed, "在职状态未识别");
        else Values[nameof(ContactRecord.IsEmployed)] = employed == null ? null : employed == "是";

        string[] keys = customer ? ["mobile1", "mobile2", "mobile3", "mobile4", "mobile5", "tel1", "tel2", "tel3", "tel4", "tel5", "mobile", "tel"] : ["mobile_phone__c"];
        var phones = new List<string>();
        foreach (var phone in keys.Select(Text).OfType<string>().Distinct(StringComparer.Ordinal))
        {
            if (phones.Count >= 10 || !Valid(new CustomerContactInput(Name, [phone])))
                ExceptionValue("电话", phone, "电话超限或格式不符，未写入该号码");
            else phones.Add(phone);
        }
        if (phones.Count == 0 && !Warnings.Any(x => x.StartsWith("电话", StringComparison.Ordinal))) Warnings.Add("源联系人缺少电话，未填占位号码");
        if (phones.Count != 0 || !Warnings.Any(x => x.StartsWith("电话", StringComparison.Ordinal)))
            Values[nameof(ContactRecord.Phones)] = phones.ToArray();
        var email = Text(customer ? "email" : "email_address__c");
        if (email == null) Values[nameof(ContactRecord.Emails)] = Array.Empty<string>();
        else if (Valid(new CustomerContactInput(Name, []) { Emails = [email] })) Values[nameof(ContactRecord.Emails)] = new[] { email };
        else ExceptionValue("邮箱", email, "邮箱格式不符，未覆盖该字段");
    }

    private static bool Valid(CustomerContactInput value) => Validator.TryValidateObject(value, new ValidationContext(value), null, true);
}
