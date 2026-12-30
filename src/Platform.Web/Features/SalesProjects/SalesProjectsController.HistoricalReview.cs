using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.SalesProjects;

public sealed partial class SalesProjectsController
{
    private const int ReviewPageSize = 20;

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
    public sealed record ReviewBatch([Required, MinLength(1), MaxLength(ReviewPageSize)] List<ReviewItem> Items);

    [JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow), JsonNumberHandling(JsonNumberHandling.Strict)]
    public sealed record ReviewItem(Guid ProjectId, long Version, Guid? QuoteId, decimal? Total, decimal? CostTotal,
        DateOnly? CompletedDate);

    // These cases are staged offline. No normal project/quote command can opt into this workflow.
    private static bool CanConfirmHistory(SalesProject project, ProjectContent content, Guid actorId, out ProjectQuote? quote)
    {
        quote = null;
        if (project.CompletedDate != null || project.Version < 1) return false;
        if (project.Stage == SalesProjectRules.ClosedStage)
        {
            if (content.ClosingReview == null) return false;
            if (project.Result is "lost" or "invalid") return content.Quotes.Count == 0;
            if (project.Result != "won") return false;
        }
        else if (project.Stage != 5 || project.Result != "open" || content.ClosingReview != null) return false;

        if (content.Quotes.Where(SalesProjectRules.BlocksSubmission).ToArray() is not
            [{ Kind: "simple", HistoricalReview: true, Status: "pending", WithdrawnAt: null, SubmittedAt: not null,
                Steps: [{ Status: "pending", DecidedAt: null } step] } pending] || step.UserId != actorId ||
            pending.SubmittedBy == actorId && !pending.AllowSelfApproval) return false;
        quote = pending;
        return true;
    }

    [RequireAdmin, HttpGet("historical-review")]
    public async Task<IActionResult> HistoricalReview(CancellationToken token, [Range(1, 100000)] int page = 1)
    {
        var actorId = ActorId;
        var queue = db.SalesProjects.FromSql($"""
            SELECT * FROM "SalesProjects" p WHERE p."CompletedDate" IS NULL AND (
                (p."Stage" = 7 AND p."Result" IN ('lost','invalid') AND p."Content"::jsonb ? 'closingReview')
                OR (p."Stage" IN (5,7) AND p."Content"::jsonb @> jsonb_build_object('quotes', jsonb_build_array(
                    jsonb_build_object('historicalReview', true, 'status', 'pending', 'steps', jsonb_build_array(
                        jsonb_build_object('userId', {actorId.ToString()}::text, 'status', 'pending'))))))
            )
            """).AsNoTracking();
        await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var total = await queue.CountAsync(token);
        var rows = await (from project in queue join customer in db.Customers on project.CustomerId equals customer.Id
            orderby project.Code select new { project, customerName = customer.FullName })
            .Skip((page - 1) * ReviewPageSize).Take(ReviewPageSize).ToArrayAsync(token);
        var items = new List<object>();
        foreach (var row in rows)
        {
            var p = row.project;
            var content = p.Read();
            if (!CanConfirmHistory(p, content, actorId, out var quote))
                return Conflict(Error("历史记录与核价要求不符，请检查单据和待办状态"));
            items.Add(new {
                projectId = p.Id, p.Code, p.Name, row.customerName, p.Version, p.Stage, p.Result,
                createdDate = BusinessDate.FromInstant(p.CreatedAt), completedDate = content.ClosingReview?.ProposedDate,
                quoteId = quote?.Id, total = quote?.Total, costTotal = quote?.CostTotal,
                note = quote?.Note ?? "手动处理｜AI 助手：未取得可靠完结日期，请凭记录核实，仅登记日期。"
            });
        }
        await tx.CommitAsync(token);
        return Ok(new { items, total, page });
    }

    [RequireAdmin, HttpPost("historical-review/confirm")]
    public async Task<IActionResult> ConfirmHistory(ReviewBatch batch, CancellationToken token)
    {
        if (batch.Items.Any(i => i == null || i.ProjectId == Guid.Empty) ||
            batch.Items.Select(i => i.ProjectId).Distinct().Count() != batch.Items.Count)
            return BadRequest(Error("项目编号无效或重复"));
        await using var tx = await db.Database.BeginTransactionAsync(token);
        var actor = await ActiveApprovalUsers([ActorId]).SingleOrDefaultAsync(token);
        if (actor?.Role != Role.Admin) return Forbid();
        // Acquire all row locks in the same order; one stale row cancels the whole selection.
        foreach (var input in batch.Items.OrderBy(i => i.ProjectId))
        {
            var project = await LockProject(input.ProjectId, token);
            if (project == null) return NotFound();
            if (project.Version != input.Version) return Conflict(Error("项目已更新，请刷新核价清单后重新核对"));
            var content = project.Read();
            if (!CanConfirmHistory(project, content, actor.Id, out var quote) || quote?.Id != input.QuoteId)
                return Conflict(Error("单据不在当前账号的待核范围内，请刷新后重新核对"));
            var closed = project.Stage == SalesProjectRules.ClosedStage;
            if (closed != input.CompletedDate.HasValue || input.CompletedDate is { } day &&
                (day < BusinessDate.FromInstant(project.CreatedAt) || day > BusinessDate.Today))
                return BadRequest(Error("已完结项目须核实建档日至今天的完结日期；在办项目不填日期"));
            var now = DateTimeOffset.UtcNow;
            if (quote != null)
            {
                if (input.Total is not decimal total || input.CostTotal is not decimal cost ||
                    SalesProjectRules.QuoteAmountError(total, cost) != null)
                    return BadRequest(Error("请核对含税出货价格和拿货成本，金额最多两位小数"));
                var decision = FormattableString.Invariant($"历史核价：出货价格 {quote.Total:0.00} → {total:0.00} 元，拿货成本 {quote.CostTotal:0.00} → {cost:0.00} 元");
                quote.Total = total;
                quote.CostTotal = cost;
                quote.Status = "approved";
                var step = quote.Steps[0];
                step.Status = "approved";
                step.UserName = UserName(actor);
                step.Opinion = decision;
                step.DecidedAt = now;
                if (!SalesProjectRules.QuoteApproved(content)) return BadRequest(Error("简易报价内容无效，未确认"));
                Audit(content, actor, "approval", $"报价单 {quote.Code} {decision}，确认通过");
            }
            else if (input.Total != null || input.CostTotal != null)
                return BadRequest(Error("日期核实不得附带报价金额"));
            if (closed)
            {
                var proposed = content.ClosingReview!.ProposedDate?.ToString("yyyy-MM-dd") ?? "未提供";
                project.CompletedDate = input.CompletedDate;
                content.ClosingReview = null;
                Audit(content, actor, "dateReview", $"历史完结日期核实：候选 {proposed}，确认 {input.CompletedDate:yyyy-MM-dd}");
            }
            project.Version++;
            project.UpdatedAt = DateTimeOffset.UtcNow;
            project.Write(content);
        }
        await db.SaveChangesAsync(token);
        await tx.CommitAsync(token);
        return Ok(new { confirmed = batch.Items.Count });
    }
}
