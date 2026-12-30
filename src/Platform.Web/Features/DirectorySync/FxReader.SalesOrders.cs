using System.Buffers.Binary;
using System.Globalization;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Platform.Web.Features.SalesOrders;

namespace Platform.Web.Features.DirectorySync;

// Never inherit a legacy API preview/schedule or a different web account's approval.
internal sealed record SalesOrderScope(string Tenant, string TenantId, string EmployeeId, string DepartmentId)
{
    internal string Key => Convert.ToHexStringLower(SHA256.HashData(
        JsonSerializer.SerializeToUtf8Bytes(new { source = "sales-order-web-index-v1", Tenant, TenantId, EmployeeId, DepartmentId })));

    internal static SalesOrderScope? Load(JsonElement root)
    {
        static string? Id(JsonElement web, string name) => web.TryGetProperty(name, out var field) &&
            field.ValueKind == JsonValueKind.String && Regex.IsMatch(field.GetString()!, "^[1-9][0-9]{0,18}\\z") ? field.GetString() : null;
        if (!root.TryGetProperty("salesOrderWeb", out var web) || web.ValueKind != JsonValueKind.Object ||
            !root.TryGetProperty("salesOrderDepartmentId", out var value) || value.ValueKind != JsonValueKind.Number ||
            !value.TryGetInt32(out var department) || department is <= 0 or 999999 ||
            !root.TryGetProperty("ea", out var ea) || ea.ValueKind != JsonValueKind.String ||
            !Regex.IsMatch(ea.GetString()!, "^[A-Za-z0-9_.-]{1,128}\\z") ||
            Id(web, "tenantId") is not { } tenantId || Id(web, "employeeId") is not { } employeeId) return null;
        return new(ea.GetString()!, tenantId, employeeId, department.ToString(CultureInfo.InvariantCulture));
    }
}

internal sealed record SalesOrderWebDetail(string? CustomerName, string? ProjectName, Dictionary<string, string?> Fields,
    string? UnresolvedProjectId = null, SalesOrderContract[]? ContractFiles = null);
internal sealed record SalesOrderSnapshot(string Tenant, Dictionary<string, string> Owners, List<JsonElement> Rows,
    Dictionary<string, string> Columns, Dictionary<string, Dictionary<string, string>> Options)
{
    internal Dictionary<string, SalesOrderWebDetail>? WebDetails { get; init; }
    internal SalesOrderSelection? Selection { get; init; }
}

internal static class SalesOrderWebFields
{
    internal static readonly IReadOnlyDictionary<string, string> Labels = new Dictionary<string, string>
    {
        ["manufacturerSales"] = "原厂销售", ["partnerName"] = "合作甲方名称", ["salesType"] = "销售类型",
        ["companyName"] = "所属公司", ["purchaseCost"] = "采购成本", ["performanceDepartment"] = "业绩部门",
        ["marketingExpense"] = "市场活动费用", ["usedMarketingExpense"] = "已使用市场活动费用",
        ["remainingMarketingExpense"] = "剩余可申请市场活动费用", ["grossProfit"] = "毛利额", ["grossMargin"] = "不含税毛利率",
        ["source"] = "来源", ["recordType"] = "业务类型", ["businessType"] = "商务类型", ["invoiceRequired"] = "是否开票",
        ["invoiceType"] = "开票类型", ["invoiceEmail"] = "发票收件邮箱", ["contracts"] = "合同上传", ["contractType"] = "合同类型",
        ["profitCalculation"] = "是否利润计算", ["targetGrossProfit"] = "目标毛利额(隐藏)", ["otherProfitRecovery"] = "其他利润补回",
        ["warrantyDays"] = "质保期天数", ["industryScenario"] = "行业场景", ["hasWarranty"] = "是否有质保",
        ["warrantyPeriod"] = "质保期", ["serviceDeadline"] = "服务截止日期", ["goldAdvanceBalance"] = "金牌预付款余额",
        ["goldDeduction"] = "金牌扣款金额"
    };
}

internal sealed partial class FxReader
{
    private const string SalesOrders = "SalesOrderObj";
    internal const string SalesDepartment = "云信安销售部";

    internal static string OrderOwner(JsonElement row)
    {
        var value = Property(row, "owner");
        if (value.ValueKind == JsonValueKind.Array && value.GetArrayLength() == 1) value = value[0];
        if (value.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(value.GetString()))
            throw new SyncGuardException("销售订单负责人缺失、无效或不唯一。");
        return value.GetString()!;
    }
}

// Only the order connector sees the authorized web page. There is no credential transfer,
// URL parameter, reusable snapshot file, or fallback to an OpenAPI request.
internal static class SalesOrderWebSource
{
    internal const string SocketPath = "/run/sales-orders-web/orders.sock";
    internal static bool Connected => Socket.OSSupportsUnixDomainSockets && File.Exists(SocketPath);
    private static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        AllowDuplicateProperties = false,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        RespectRequiredConstructorParameters = true,
        RespectNullableAnnotations = true
    };

    private sealed record WebFile(string Id, string Name, long Size);
    private sealed record WebRow(string Id, string TenantId, string DepartmentId, string Department, string OwnerId,
        string OwnerName, long Modified, string? Number, string? Customer, string? Project, string? Amount,
        string? Remark, string? Date, string? Status, string? Currency, Dictionary<string, string?> Fields,
        WebFile[] ContractFiles, string? UnresolvedProjectId = null);
    private sealed record Reply(SalesOrderScope? Scope = null, int Total = 0, WebRow[]? Orders = null,
        string? Error = null, OrderListItem[]? Index = null);

    private static async Task<byte[]> ReadFrameAsync(Stream stream, CancellationToken ct)
    {
        var header = new byte[4];
        await stream.ReadExactlyAsync(header, ct);
        var length = BinaryPrimitives.ReadInt32BigEndian(header);
        if (length is <= 0 or > 32 * 1024 * 1024) throw new SyncGuardException("销售订单网页批次大小异常。");
        var frame = new byte[length];
        await stream.ReadExactlyAsync(frame, ct);
        return frame;
    }

    internal static async Task<SalesOrderSnapshot> ReadAsync(SalesOrderScope scope, bool forceFull,
        SalesOrderIndex index, SalesOrderFileTransfer? transfer, CancellationToken ct)
    {
        if (!Socket.OSSupportsUnixDomainSockets) throw new SyncGuardException("请在已授权测试站连接销售订单网页。");
        try
        {
            using var socket = new Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified);
            await socket.ConnectAsync(new UnixDomainSocketEndPoint(SocketPath), ct);
            await using var stream = new NetworkStream(socket);
            await stream.WriteAsync(transfer == null ? "orders-v4:preview\n"u8.ToArray() : "orders-v4:apply\n"u8.ToArray(), ct);
            var listing = Decode(scope, await ReadFrameAsync(stream, ct));
            if (listing.Orders != null) throw new SyncGuardException("销售订单清单阶段异常。");
            var items = SalesOrderIndex.Validate(listing.Index, listing.Total);
            var selection = await index.SelectAsync(scope, forceFull, items, ct);
            await stream.WriteAsync(JsonSerializer.SerializeToUtf8Bytes(selection.Requested), ct);
            await stream.WriteAsync("\n"u8.ToArray(), ct);
            var snapshot = Parse(scope, await ReadFrameAsync(stream, ct), selection);
            if (transfer != null) await transfer.ReceiveAsync(snapshot, stream, ct);
            return snapshot;
        }
        catch (Exception ex) when (ex is IOException or SocketException)
        {
            throw new SyncGuardException("销售订单网页连接不可用，请先启动本实例连接器并确认纷享已登录。");
        }
    }

    private static Reply Decode(SalesOrderScope scope, ReadOnlySpan<byte> json)
    {
        Reply? reply;
        try { reply = JsonSerializer.Deserialize<Reply>(json, Options); }
        catch (JsonException) { throw new SyncGuardException("销售订单网页返回不完整或字段格式异常。"); }
        if (reply?.Error is { } error) throw new SyncGuardException(error switch
        {
            "identity" or "department" => "请核对纷享网页企业、操作人和销售订单负责人的主属部门。",
            "incomplete" => "订单范围为空、达到网页列表上限或分页不完整。保留原有订单。",
            "revision" => "读取期间订单清单或详情已变化，请重新试算。",
            "schema" or "option" or "reference" or "attachment" or "amount" or "field" or "date" => "销售订单字段、关联或权限已变化，请核对网页详情。",
            _ => "读取销售订单网页失败，请核对登录、权限和服务状态。"
        });
        if (reply?.Scope != scope) throw new SyncGuardException("销售订单网页授权范围不符。");
        return reply;
    }

    internal static SalesOrderSnapshot Parse(SalesOrderScope scope, ReadOnlySpan<byte> json, SalesOrderSelection? selection = null)
    {
        var reply = Decode(scope, json);
        if (reply.Index != null || reply.Total is < 0 or >= 1000 || reply.Orders?.Length != reply.Total ||
            (selection == null ? reply.Total == 0 : reply.Total != selection.Requested.Length))
            throw new SyncGuardException("销售订单网页详情数量与本次请求不符，拒绝覆盖现有订单。");
        var details = new Dictionary<string, SalesOrderWebDetail>(StringComparer.Ordinal);
        var fileIds = new HashSet<string>(StringComparer.Ordinal);
        long fileBytes = 0;
        var snapshot = new SalesOrderSnapshot(scope.Tenant, [], [], new()
        {
            ["number"] = "name", ["amount"] = "amount", ["date"] = "date", ["currency"] = "currency",
            ["status"] = "status", ["remark"] = "remark"
        }, []) { WebDetails = details, Selection = selection };
        foreach (var row in reply.Orders)
        {
            if (row == null || row.TenantId != scope.TenantId || row.DepartmentId != scope.DepartmentId ||
                row.Department is not (FxReader.SalesDepartment or "云信安-销售部") ||
                !Regex.IsMatch(row.Id, "^[a-fA-F0-9]{24}\\z") || !Regex.IsMatch(row.OwnerId, "^[1-9][0-9]*\\z") ||
                string.IsNullOrWhiteSpace(row.OwnerName) || string.IsNullOrWhiteSpace(row.Number) ||
                row.Modified <= 0 || ProjectValues.Timestamp(row.Modified.ToString(CultureInfo.InvariantCulture)) == null ||
                (snapshot.Owners.TryGetValue(row.OwnerId, out var prior) && prior != row.OwnerName))
                throw new SyncGuardException("销售订单网页记录的企业、部门、负责人或来源标识不符。");
            selection?.CheckDetail(snapshot.Rows.Count, row.Id, row.OwnerId, row.Modified, row.ContractFiles.Length);
            foreach (var file in row.ContractFiles)
            {
                if (file == null || !SalesOrderContract.IsHexId(file.Id) || !fileIds.Add(file.Id) ||
                    !SalesOrderContract.ValidName(file.Name) || file.Size is <= 0 or > 64 * 1024 * 1024 ||
                    (fileBytes += file.Size) > 2L * 1024 * 1024 * 1024)
                    throw new SyncGuardException("销售订单合同标识、文件名或大小异常。");
            }
            var files = row.ContractFiles.Select(f => new SalesOrderContract(f.Id, f.Name, f.Size, "")).ToArray();
            var listed = files.Length == 0 ? null : string.Join('\n', files.Select(f => $"{f.Name}（{f.Size} B）"));
            if (row.Fields.GetValueOrDefault("contracts") != listed || row.Fields.Count != SalesOrderWebFields.Labels.Count || !row.Fields.Keys.All(SalesOrderWebFields.Labels.ContainsKey) ||
                row.Fields.Values.Any(value => value is { Length: > 65536 } || value?.Contains('\0') == true) ||
                (row.UnresolvedProjectId is { } reference && (row.Project != null || !Regex.IsMatch(reference, "^[a-fA-F0-9]{24}\\z"))) ||
                !details.TryAdd(row.Id, new(row.Customer, row.Project, row.Fields, row.UnresolvedProjectId, files)))
                throw new SyncGuardException("销售订单网页字段不完整或来源编号重复。");
            snapshot.Owners[row.OwnerId] = row.OwnerName;
            snapshot.Rows.Add(JsonSerializer.SerializeToElement(new
            {
                _id = row.Id, owner = row.OwnerId, name = row.Number, amount = row.Amount, date = row.Date,
                status = row.Status, currency = row.Currency, remark = row.Remark, last_modified_time = row.Modified
            }));
        }
        return snapshot;
    }
}
