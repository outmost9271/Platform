using System.Globalization;
using Platform.Web.Features.SalesProjects;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.DirectorySync;

// The source baseline is independent of the user's edits. Only a change on the
// source side is a proposed write; a differing local value is never silently lost.
internal sealed record NativeBaseline(string Name, Guid Customer, Guid Owner, decimal? Amount, string Status,
    string Type, DateOnly Signing, Guid[] Contacts, Guid[] Channels, int Stage, string Result,
    Dictionary<string, string> Discovery);

internal static class NativeProject
{
    private static readonly string[] DiscoveryKeys = ["问题", "动因", "方法", "价值", "阻碍"];

    internal static (int Stage, string Result) Progress(string? stage, bool simplified) => stage switch
    {
        "已签约" => (7, "won"), "输单" => (7, "lost"), "无效" => (7, "invalid"),
        "项目中标" => (6, "open"),
        "4-2制定投标策略" => (simplified ? 4 : 5, "open"),
        "4-1方案共识" => (4, "open"),
        "3影响选择" => (simplified ? 1 : 2, "open"),
        _ => (1, "open")
    };

    internal static NativeBaseline? Map(ImportedProject item, ProjectDetail detail, Guid[] contacts)
    {
        if (item.CustomerId is not Guid customer || item.Name.Length is 0 or > 200 ||
            !DateOnly.TryParseExact(detail.ExpectedSigningDate, "yyyy-MM-dd", CultureInfo.InvariantCulture,
                DateTimeStyles.None, out var date) || date == DateOnly.MinValue || date == DateOnly.MaxValue) return null;
        var status = detail.ProjectStatus switch
        {
            "必签" => "committed", "冲刺" => "sprint", "高风险" => "highRisk", _ => "unknown"
        };
        var type = detail.ProjectType switch
        {
            "接触类" => "initialContact", "10W以下" => "under100k", "续费" => "renewal", _ => "other"
        };
        var (stage, result) = Progress(item.Stage, SalesProjectRules.IsSimplifiedType(type));
        var discovery = new Dictionary<string, string>();
        for (var i = 0; i < DiscoveryKeys.Length; i++)
            if (detail.Fields.TryGetValue(DiscoveryKeys[i], out var text) && text.Length is > 0 and <= 4000)
                discovery[SalesProjectRules.Stages[0].Fields[i]] = text;
        // Upstream sometimes pads a valid price with additional zeroes. Never round a sub-fen price.
        var amount = item.OpportunityAmount;
        if (amount is { } value && value.Scale > 2 && decimal.Round(value, 2) == value) amount = decimal.Round(value, 2);
        return new(item.Name, customer, item.OwnerId, amount, status, type, date, contacts,
            item.ChannelId is Guid channel ? [channel] : [], stage, result, discovery);
    }

    internal static SalesProject Create(ImportedProject item, ProjectDetail detail, NativeBaseline source,
        DateTimeOffset created, Guid runId)
    {
        var project = new SalesProject
        {
            Id = item.Id, SourceId = item.SourceId, Name = source.Name, OwnerId = source.Owner,
            CustomerId = source.Customer, ContactIds = source.Contacts, ContactNames = detail.Contacts,
            ChannelIds = source.Channels, ChannelNames = item.ChannelName != null ? [item.ChannelName] : [],
            OpportunityAmount = source.Amount, ProjectStatus = source.Status, ProjectType = source.Type,
            ExpectedSigningDate = source.Signing, Stage = source.Stage, Result = source.Result,
            CreatedAt = created, UpdatedAt = item.SourceModifiedAt is { } time && time >= created ? time : created
        };
        var content = new ProjectContent();
        if (source.Discovery.Count > 0) content.Stages[1] = new ProjectStageData { Fields = new(source.Discovery) };
        Stamp(project, item, detail, content, runId, true);
        return project;
    }

    // Work on a detached copy; neither a conflict nor a preview may mutate tracked entities.
    internal static string? Merge(SalesProject project, NativeBaseline prior, NativeBaseline next,
        ImportedProject item, ProjectDetail detail, Guid runId)
    {
        var content = project.Read();
        var conflicts = new List<string>();
        var changed = false;
        void Set<T>(string field, T oldValue, T current, T proposed, Action<T> update)
        {
            var comparer = EqualityComparer<T>.Default;
            if (comparer.Equals(oldValue, proposed) || comparer.Equals(current, proposed)) return;
            if (!comparer.Equals(oldValue, current) || proposed == null) { conflicts.Add(field); return; }
            update(proposed);
            changed = true;
        }
        if (project.CustomerId != next.Customer || prior.Customer != next.Customer) return "客户归属变化，需人工核实";
        if (project.Stage == SalesProjectRules.ClosedStage && content.CompletedBy.HasValue)
            return "本地项目已正式完结，保留本地结果和业绩";
        // The estimate belongs to the local project; never clear or rescale it to fit a source change.
        if (prior.Amount != next.Amount && project.EstimatedGrossProfit is { } profit &&
            !SalesProjectRules.ValidEstimatedGrossProfit(profit, next.Amount))
            return "来源商机金额为空或低于已录预估毛利，整条保留。请核对来源金额和「编辑项目资料」中的预估毛利";
        Set("项目名称", prior.Name, project.Name, next.Name, v => project.Name = v);
        Set("负责人", prior.Owner, project.OwnerId, next.Owner, v => project.OwnerId = v);
        Set("商机金额", prior.Amount, project.OpportunityAmount, next.Amount, v => project.OpportunityAmount = v);
        Set("预签时间", prior.Signing, project.ExpectedSigningDate, next.Signing, v => project.ExpectedSigningDate = v);
        Set("项目状态", prior.Status, project.ProjectStatus, next.Status, v => project.ProjectStatus = v);
        if (project.IsLowRisk && project.ProjectStatus != "sprint") conflicts.Add("低风险标记");
        if (!prior.Contacts.SequenceEqual(next.Contacts) && !project.ContactIds.SequenceEqual(next.Contacts))
        {
            if (next.Contacts.Length == 0 || !project.ContactIds.SequenceEqual(prior.Contacts)) conflicts.Add("联系人");
            else { project.ContactIds = next.Contacts; project.ContactNames = detail.Contacts; changed = true; }
        }
        if (!prior.Channels.SequenceEqual(next.Channels) && !project.ChannelIds.SequenceEqual(next.Channels))
        {
            if (prior.Channels.Length > 0 || project.ChannelIds.Length > 0 || item.ChannelName == null) conflicts.Add("关联渠道");
            else { project.ChannelIds = next.Channels; project.ChannelNames = [item.ChannelName]; changed = true; }
        }
        if ((prior.Stage, prior.Type, prior.Result) != (next.Stage, next.Type, next.Result))
        {
            if ((project.Stage, project.ProjectType, project.Result) != (prior.Stage, prior.Type, prior.Result) ||
                content.Quotes.Count != 0 || content.Events.Any(e => e.Type is "stage" or "rollback" or "advance" or "complete"))
                conflicts.Add("本地流程已有变更或报价");
            else { project.Stage = next.Stage; project.ProjectType = next.Type; project.Result = next.Result; changed = true; }
        }
        foreach (var field in prior.Discovery.Keys.Union(next.Discovery.Keys))
        {
            var current = content.Stages.GetValueOrDefault(1)?.Fields.GetValueOrDefault(field);
            Set(field, prior.Discovery.GetValueOrDefault(field), current, next.Discovery.GetValueOrDefault(field), value =>
            {
                if (!content.Stages.TryGetValue(1, out var stage)) content.Stages[1] = stage = new ProjectStageData();
                stage.Fields[field] = value!;
            });
        }
        if (conflicts.Count > 0) return "本地修改与来源冲突，整条保留：" + string.Join('、', conflicts);
        if (changed || project.SourceIssue != item.Issue || project.SourceType != detail.SourceType ||
            project.SourceStage != item.Stage || project.SourceStatus != detail.ProjectStatus)
            Stamp(project, item, detail, content, runId, false);
        return null;
    }

    private static void Stamp(SalesProject project, ImportedProject item, ProjectDetail detail,
        ProjectContent content, Guid runId, bool create)
    {
        project.SourceStage = item.Stage;
        project.SourceStatus = detail.ProjectStatus;
        project.SourceType = detail.SourceType;
        project.SourceIssue = item.Issue;
        var now = DateTimeOffset.UtcNow;
        if (!create) { project.Version++; project.UpdatedAt = now; }
        var label = create ? "同步建档" : "同步更新";
        // Timestamp records when we actually observed this stage, never an inferred approval or signing date.
        content.Record(new ProjectEvent(now, Guid.Empty, "纷享同步", "directorySync",
            $"{label}，原阶段：{item.Stage ?? "未填写"}，批次：{runId}"), project);
        project.Write(content);
    }
}
