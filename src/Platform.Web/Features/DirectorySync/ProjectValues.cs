using System.Globalization;
using System.Text.Json;

namespace Platform.Web.Features.DirectorySync;

internal sealed class ProjectValues(JsonElement row, Dictionary<string, Dictionary<string, string>> options)
{
    private static readonly CultureInfo Invariant = CultureInfo.InvariantCulture;
    private static readonly (string Key, string Label, bool Select)[] Supplement =
    [
        ("sales_status", "阶段状态", true), ("sales_process_id", "销售流程", true),
        ("project_source__c", "项目来源", true), ("field_2S1ZG__c", "问题", false),
        ("understand_project_plan__c", "动因", false), ("project_budget_clearance__c", "方法", false),
        ("winning_strategy_or_purcha__c", "价值", false), ("obstacle__c", "阻碍", false),
        ("risk_plan__c", "风险与计划", false), ("funding_source__c", "资金来源", true),
        ("purchase_type__c", "采购形式", true), ("lost_reason", "输单原因", true),
        ("invalid_reason__c", "作废原因", false), ("amount", "商机金额（做统计，非主金额）", false)
    ];

    internal List<string> Issues { get; } = [];
    internal string? Text(string key) => Read(row, key);
    internal static string? Read(JsonElement value, string key)
    {
        if (!value.TryGetProperty(key, out var field) || field.ValueKind == JsonValueKind.Null) return null;
        if (field.ValueKind is not (JsonValueKind.String or JsonValueKind.Number))
            throw new SyncGuardException($"项目字段 {key} 数据类型异常，未覆盖历史");
        var text = field.ToString().Trim();
        if (text.Contains('\0')) throw new SyncGuardException($"项目字段 {key} 包含无效字符");
        return text.Length == 0 ? null : text;
    }

    private string? Label(string key)
    {
        var value = Text(key);
        if (value == null) return null;
        var label = options.GetValueOrDefault(key)?.GetValueOrDefault(value);
        if (!string.IsNullOrWhiteSpace(label)) return label;
        Issues.Add($"{key} 选项未识别，保留原码");
        return value;
    }

    internal static string Classify(string? type) => type switch
    {
        "接触类" => "接触类", "五万以下" or "10W以下" => "10W以下", "服务续费" or "续费" => "续费",
        null or "" => "未填写", _ => "其他"
    };

    internal static DateTimeOffset? Timestamp(string? value) => long.TryParse(value, Invariant, out var stamp) &&
        stamp is > 0 and <= 253402300799999 ? DateTimeOffset.FromUnixTimeMilliseconds(stamp) : null;

    internal static string? SigningDate(string? value)
    {
        if (DateOnly.TryParseExact(value, "yyyy-MM-dd", Invariant, DateTimeStyles.None, out var day))
            return day.ToString("yyyy-MM-dd", Invariant);
        return Timestamp(value) is { } stamp ? BusinessDate.FromInstant(stamp).ToString("yyyy-MM-dd", Invariant) : null;
    }

    internal static decimal? Amount(string? value) =>
        decimal.TryParse(value, NumberStyles.AllowDecimalPoint | NumberStyles.AllowLeadingSign, Invariant, out var amount)
        && amount is >= 0.01m and <= 9999999999.99m && decimal.Round(amount, 2) == amount ? amount : null;

    internal ProjectDetail Describe(ImportedProject item, ProjectOwner owner, string[] contacts, string[] contactIds)
    {
        var type = Label("project_type__c");
        var status = Label("risk_status__c");
        var signDate = SigningDate(Text("pre_sign_time__c"));
        var rawAmount = Text("my_company_budget_w__c");
        item.OpportunityAmount = Amount(rawAmount);
        item.Stage = Label("sales_stage");
        item.SourceModifiedAt = Timestamp(Text("last_modified_time"));
        if (string.IsNullOrWhiteSpace(item.Name)) Issues.Add("项目简称缺失");
        if (type == null) Issues.Add("项目类型未填写");
        if (status is not ("必签" or "冲刺" or "高风险")) Issues.Add("原状态为空或无对应本地状态");
        if (signDate == null) Issues.Add("预签时间缺失或格式不符");
        if (item.Stage == null) Issues.Add("原商机阶段缺失");
        if (!item.OpportunityAmount.HasValue) Issues.Add(rawAmount == null ? "商机金额为空，未填零" : "商机金额超出范围或精度，未取整");
        var fields = new Dictionary<string, string>();
        foreach (var (key, label, select) in Supplement)
            if ((select ? Label(key) : Text(key)) is { } text) fields.Add(label, text);
        if (Text("account_id") is { } customer) fields["来源客户编号"] = customer;
        if (Text("cooperation_channel__c") is { } channel) fields["来源渠道编号"] = channel;
        if (contactIds.Length > 0) fields["来源联系人编号"] = string.Join("、", contactIds);
        if (Timestamp(Text("create_time")) is { } created) fields["源建档时间"] = created.ToOffset(TimeSpan.FromHours(8)).ToString("yyyy-MM-dd HH:mm:ss zzz", Invariant);
        if (!item.OpportunityAmount.HasValue && rawAmount != null) fields["源商机金额原值"] = rawAmount;
        if (signDate == null && Text("pre_sign_time__c") is { } date) fields["源预签时间原值"] = date;
        return new ProjectDetail(owner.Name, type, Classify(type), status, signDate, contacts, fields);
    }
}
