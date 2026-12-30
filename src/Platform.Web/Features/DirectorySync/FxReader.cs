using System.Text.Json;

namespace Platform.Web.Features.DirectorySync;

internal sealed record FxSnapshot(string Tenant, Dictionary<string, List<JsonElement>> Rows,
    Dictionary<string, Dictionary<string, Dictionary<string, string>>> Options);

internal sealed partial class FxReader : IDisposable
{
    private const int PageSize = 100;
    private const string Channels = "channel_management__c";
    private const string Partners = "main_partner__c";
    private static readonly string[] CommonFields = ["_id", "name", "life_status", "create_time", "last_modified_time"];
    private static readonly Dictionary<string, string[]> Projections = new(StringComparer.Ordinal)
    {
        [Channels] =
        [
            .. CommonFields, "channel_type__c", "main_partner1__c", "multi_line_text__c", "cooperation_demand__c",
            "cooperation_focus__c", "collaboration_confirmation__c"
        ],
        ["ContactObj"] =
        [
            .. CommonFields, "account_id", "job_title", "gender", "is_employed__c", "customer_attitude_level__c",
            "mobile1", "mobile2", "mobile3", "mobile4", "mobile5", "tel1", "tel2", "tel3", "tel4", "tel5",
            "mobile", "tel", "email", "remark"
        ],
        ["channel_contact__c"] =
        [
            .. CommonFields, "channel_name__c", "mobile_phone__c", "position__c", "gender__c", "is_employed__c",
            "email_address__c", "customer_attitude_level__c"
        ],
        ["SupplierObj"] = [.. CommonFields, "supplier_id", "is_enable", "tel", "email", "url", "address"],
        ["AccountObj"] =
        [
            .. CommonFields, "remark", "address", "channel_company_name__c", "account_no",
            "uniform_social_credit_code", "field_yJ93d__c", "secondary_industry1__c"
        ]
    };

    internal delegate Task<JsonDocument> CrmPost(string apiName, string path, object body,
        CancellationToken cancellationToken);

    // A single reader owns the token and rate limit, including across consecutive snapshots.
    private readonly SemaphoreSlim _readLock = new(1, 1);

    public bool Configured => _credentials != null;

    public async Task<FxSnapshot> ReadAsync(CancellationToken cancellationToken)
    {
        await _readLock.WaitAsync(cancellationToken);
        try
        {
            var session = await AuthorizeAsync(cancellationToken);
            var snapshot = new FxSnapshot(session.Tenant, new(StringComparer.Ordinal), new(StringComparer.Ordinal));
            foreach (var (apiName, fields) in Projections)
            {
                snapshot.Options.Add(apiName, await DescribeAsync(PostAsync, apiName, fields, cancellationToken));
                snapshot.Rows.Add(apiName, await QueryAsync(PostAsync, apiName, fields, cancellationToken));
            }

            snapshot.Options.Add(Partners, new(StringComparer.Ordinal));
            snapshot.Rows.Add(Partners, await ReadPartnersAsync(snapshot.Rows[Channels], cancellationToken));
            cancellationToken.ThrowIfCancellationRequested();
            return snapshot;
        }
        finally
        {
            _readLock.Release();
        }
    }

    private static async Task<Dictionary<string, Dictionary<string, string>>> DescribeAsync(CrmPost post,
        string apiName, string[] projection, CancellationToken cancellationToken)
    {
        using var response = await post(apiName, "/cgi/crm/v2/object/describe", new
        {
            data = new { apiName },
            includeDetail = false
        }, cancellationToken);
        var data = Property(response.RootElement, "data");
        var fields = Property(Property(data, "describe"), "fields");
        return ReadOptions(apiName, projection, fields);
    }

    private static Dictionary<string, Dictionary<string, string>> ReadOptions(string apiName, string[] projection, JsonElement fields)
    {
        var requireActive = apiName is Projects or ProjectContacts;
        var result = new Dictionary<string, Dictionary<string, string>>(StringComparer.Ordinal);
        foreach (var name in projection)
        {
            var field = Property(fields, name);
            var active = Property(field, "is_active");
            // The project API omits is_active on the two built-in timestamps only.
            var systemTime = apiName == Projects && (name is "create_time" or "last_modified_time") &&
                Text(field, "type") == "date_time";
            if (field.ValueKind != JsonValueKind.Object ||
                ((requireActive && !systemTime || active.ValueKind != JsonValueKind.Undefined) && Scalar(active) is not ("true" or "1")))
                throw new InvalidOperationException($"纷享销客 {apiName} 描述缺少有效字段 {name}。");

            var options = Property(field, "options");
            if (options.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
                continue;
            if (options.ValueKind != JsonValueKind.Array)
                throw new InvalidOperationException($"纷享销客 {apiName} 字段 {name} 选项格式无效。");

            var labels = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var option in options.EnumerateArray())
            {
                var value = Scalar(Property(option, "value"));
                var label = Text(option, "label");
                if (value == null || label == null || !labels.TryAdd(value, label))
                    throw new InvalidOperationException($"纷享销客 {apiName} 字段 {name} 选项无效或重复。");
            }
            result.Add(name, labels);
        }
        return result;
    }

    private static async Task<List<JsonElement>> QueryAsync(CrmPost post, string apiName, string[] projection,
        CancellationToken cancellationToken, string[]? ids = null)
    {
        // The object, not the caller, determines which IN constraint must survive every cursor page.
        var filterField = apiName switch
        {
            Projects or SalesOrders when ids is { Length: > 0 and <= PageSize } => "owner",
            SalesOrders => throw new SyncGuardException("销售订单查询缺少销售部负责人范围。"),
            ProjectContacts when ids is { Length: > 0 and <= PageSize } => "new_opportunity_id",
            Projects or ProjectContacts => throw new SyncGuardException("纷享销客项目查询缺少有效授权范围。"),
            _ => "_id"
        };
        var path = apiName.EndsWith("__c", StringComparison.Ordinal)
            ? "/cgi/crm/custom/v2/data/query"
            : "/cgi/crm/v2/data/query";
        var rows = new List<JsonElement>();
        string? cursor = null;
        int? total = null;
        do
        {
            var filters = new List<object>();
            if (ids != null)
                filters.Add(new { @operator = "IN", field_name = filterField, field_values = ids });
            if (cursor != null)
                filters.Add(new { @operator = "GT", field_name = "_id", field_values = new[] { cursor } });

            var query = new
            {
                data = new
                {
                    dataObjectApiName = apiName,
                    find_explicit_total_num = true,
                    search_query_info = new
                    {
                        limit = PageSize,
                        offset = 0,
                        orders = new[] { new { fieldName = "_id", isAsc = true } },
                        filters,
                        fieldProjection = projection
                    }
                },
                returnTotalNum = 1,
                includeNull = true
            };
            // Only sales orders use the directory's open IDs. Project queries keep numeric employee IDs.
            object body = apiName == SalesOrders
                ? new { query.data, query.returnTotalNum, query.includeNull, convertUserId = true }
                : query;
            using var response = await post(apiName, path, body, cancellationToken);
            var data = Property(response.RootElement, "data");
            // GT changes the count on subsequent pages. Only the first exact total covers the entire query.
            total ??= Integer(data, "total");
            var page = Property(data, "dataList");
            if (total is null or < 0 || page.ValueKind != JsonValueKind.Array)
                throw new InvalidOperationException($"纷享销客 {apiName} 查询缺少总数或记录列表。");

            var count = page.GetArrayLength();
            if (count > PageSize || count > total.Value - rows.Count || (count == 0 && total.Value != 0))
                throw new InvalidOperationException($"纷享销客 {apiName} 查询返回意外空页或超出总数。");
            foreach (var row in page.EnumerateArray())
            {
                var id = Text(row, "_id");
                if (id == null || string.CompareOrdinal(id, cursor) <= 0 ||
                    (filterField == "_id" && ids != null && !ids.Contains(id)))
                    throw new InvalidOperationException($"纷享销客 {apiName} 查询记录编号无效、重复或乱序。");
                rows.Add(filterField == "_id" ? row.Clone() : ScopedRow(apiName, row, filterField, ids!, projection));
                cursor = id;
            }
        } while (rows.Count != total.Value);
        return rows;
    }

    private async Task<List<JsonElement>> ReadPartnersAsync(List<JsonElement> channels,
        CancellationToken cancellationToken)
    {
        var ids = new SortedSet<string>(StringComparer.Ordinal);
        foreach (var channel in channels)
        {
            var reference = Property(channel, "main_partner1__c");
            if (reference.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in reference.EnumerateArray())
                    AddReference(item);
            }
            else if (reference.ValueKind is not (JsonValueKind.Null or JsonValueKind.Undefined))
                AddReference(reference);
        }

        var partners = new List<JsonElement>();
        foreach (var batch in ids.Chunk(PageSize))
        {
            var rows = await QueryAsync(PostAsync, Partners, ["_id", "name"], cancellationToken, batch);
            if (rows.Count != batch.Length)
                throw new InvalidOperationException($"纷享销客 {Partners} 查询未覆盖所有引用。");
            partners.AddRange(rows);
        }
        return partners;

        void AddReference(JsonElement item)
        {
            var id = item.ValueKind == JsonValueKind.String ? item.GetString() : Text(item, "_id");
            if (id == null)
                throw new InvalidOperationException($"纷享销客 {Channels} 合作厂商引用格式无效。");
            if (!string.IsNullOrWhiteSpace(id))
                ids.Add(id);
        }
    }

    private static JsonElement Property(JsonElement obj, string name) =>
        obj.ValueKind == JsonValueKind.Object && obj.TryGetProperty(name, out var value) ? value : default;

    private static string? Text(JsonElement obj, string name)
    {
        var value = Property(obj, name);
        var text = value.ValueKind == JsonValueKind.String ? value.GetString() : null;
        return string.IsNullOrWhiteSpace(text) ? null : text;
    }

    private static int? Integer(JsonElement obj, string name)
    {
        var value = Property(obj, name);
        return value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var number) ? number : null;
    }

    private static string? Scalar(JsonElement value) => value.ValueKind switch
    {
        JsonValueKind.String => value.GetString(),
        JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False => value.GetRawText(),
        _ => null
    };

    public void Dispose()
    {
        _http.Dispose();
        _readLock.Dispose();
    }
}
