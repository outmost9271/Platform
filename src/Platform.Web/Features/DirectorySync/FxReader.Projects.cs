using System.Text.Json;

namespace Platform.Web.Features.DirectorySync;

internal sealed partial class FxReader
{
    private const int ProjectOwnerCount = 7;
    private const string Projects = "NewOpportunityObj";
    private const string ProjectContacts = "NewOpportunityContactsObj";
    private static readonly string[] ProjectFields =
    [
        "_id", "name", "owner", "account_id", "cooperation_channel__c", "life_status", "create_time",
        "last_modified_time", "project_type__c", "risk_status__c", "pre_sign_time__c", "sales_stage",
        "sales_status", "sales_process_id", "my_company_budget_w__c", "amount", "field_2S1ZG__c",
        "understand_project_plan__c", "project_budget_clearance__c", "winning_strategy_or_purcha__c",
        "obstacle__c", "risk_plan__c", "project_source__c", "lost_reason", "invalid_reason__c",
        "funding_source__c", "purchase_type__c"
    ];
    private static readonly string[] ProjectContactFields = ["_id", "new_opportunity_id", "contact_id", "life_status"];

    internal async Task<FxSnapshot> ReadProjectsAsync(string[] ownerIds, CancellationToken cancellationToken)
    {
        var scope = new ProjectScope(ownerIds);
        await _readLock.WaitAsync(cancellationToken);
        try
        {
            var session = await AuthorizeAsync(cancellationToken);
            return await scope.ReadAsync(session.Tenant, PostAsync, cancellationToken);
        }
        finally
        {
            _readLock.Release();
        }
    }

    internal sealed class ProjectScope
    {
        private readonly string[] _ownerIds;

        internal ProjectScope(string[] ownerIds)
        {
            // Capture the authorization before the first await. Never consult the caller's mutable array again.
            if (ownerIds is not { Length: ProjectOwnerCount })
                throw new SyncGuardException("纷享销客项目必须指定七名授权负责人。");
            _ownerIds = [.. ownerIds];
            // Numeric aliases cannot fill two slots. Requests and membership checks still use the original IDs.
            if (!_ownerIds.All(IsCrmEmployeeId) ||
                _ownerIds.Select(id => id.TrimStart('0')).Distinct(StringComparer.Ordinal).Count() != ProjectOwnerCount)
                throw new SyncGuardException("纷享销客项目授权负责人编号无效或重复。");
        }

        internal async Task<FxSnapshot> ReadAsync(string tenant, CrmPost post, CancellationToken cancellationToken)
        {
            // Check both projections before requesting any business rows.
            var snapshot = new FxSnapshot(tenant, new(StringComparer.Ordinal), new(StringComparer.Ordinal));
            snapshot.Options.Add(Projects, await DescribeAsync(post, Projects, ProjectFields, cancellationToken));
            snapshot.Options.Add(ProjectContacts,
                await DescribeAsync(post, ProjectContacts, ProjectContactFields, cancellationToken));

            var projects = await QueryAsync(post, Projects, ProjectFields, cancellationToken, _ownerIds);
            var contacts = new List<JsonElement>();
            var relationIds = new HashSet<string>(StringComparer.Ordinal);
            foreach (var batch in projects.Select(row => Text(row, "_id")!).Chunk(PageSize))
            {
                var rows = await QueryAsync(post, ProjectContacts, ProjectContactFields, cancellationToken, batch);
                foreach (var row in rows)
                {
                    if (!relationIds.Add(Text(row, "_id")!))
                        throw new SyncGuardException("纷享销客项目联系人关系跨批次重复。");
                    contacts.Add(row);
                }
            }
            cancellationToken.ThrowIfCancellationRequested();
            snapshot.Rows.Add(Projects, projects);
            snapshot.Rows.Add(ProjectContacts, contacts);
            return snapshot;
        }
    }

    private static bool IsCrmEmployeeId(string? id) => !string.IsNullOrEmpty(id) && id.All(char.IsAsciiDigit);

    internal static string ProjectOwner(JsonElement row)
    {
        var owner = Property(row, "owner");
        if (owner.ValueKind == JsonValueKind.Array && owner.GetArrayLength() == 1)
            owner = owner[0];
        var id = Scalar(owner);
        return IsCrmEmployeeId(id) ? id! : throw new SyncGuardException("纷享销客项目负责人缺失、无效或不唯一。");
    }

    private static JsonElement ScopedProjectRow(JsonElement row, string field, string[] ids, string[] projection)
    {
        var reference = field == "owner" ? ProjectOwner(row) : Text(row, field);
        if (reference == null || !ids.Contains(reference, StringComparer.Ordinal))
            throw new SyncGuardException("纷享销客项目或联系人关系不在本次授权查询范围内。");

        // The server may include implicit fields even with fieldProjection. Retain only the approved ones.
        if (row.EnumerateObject().All(p => projection.Contains(p.Name)))
            return row.Clone();
        return JsonSerializer.SerializeToElement(row.EnumerateObject().Where(p => projection.Contains(p.Name))
            .ToDictionary(p => p.Name, p => p.Value, StringComparer.Ordinal));
    }
}
