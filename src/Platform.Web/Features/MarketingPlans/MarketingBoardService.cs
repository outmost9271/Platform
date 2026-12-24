using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Account.Models;
using Platform.Web.Features.MarketingPlans.Models;
using Platform.Web.Features.Organization.Models;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.MarketingPlans;

internal sealed record MarketingBoardSelection(Guid? GroupId, Guid? MemberId)
{
    public static MarketingBoardSelection? ForDetails(string scope, Guid? groupId, Guid? memberId) => scope switch
    {
        "personal" when groupId == null && memberId == null => new(null, null),
        "team" when groupId is Guid group && group != Guid.Empty && memberId != Guid.Empty => new(group, memberId),
        _ => null
    };
}

internal sealed class MarketingBoardService(AppDbContext db, Guid actorId)
{
    private readonly MarketingPlanService planService = new(db);
    private IQueryable<UserInfo> ActiveUsers => MarketingAccess.ActiveUsers(db);

    private IQueryable<Department> Groups(MarketingAccess access) => db.Departments.AsNoTracking()
        .Where(d => access.IsAdmin || d.Id == access.PrimaryGroupId || d.LeaderId == actorId)
        .OrderBy(d => d.SortOrder).ThenBy(d => d.Name).ThenBy(d => d.Id);

    private sealed record BoardPerson(Guid Id, string Name);
    private sealed record BoardPlan(Guid Id, Guid UserId, string Kind, DateOnly Start, long Version, DateTimeOffset? ReviewedAt,
        int OpportunityCount, decimal OpportunityAmount, decimal PerformanceGoal, long GrossProfitGoal, string Content);

    private static string DisplayName(string realName, string? userName)
    {
        var name = realName.Trim();
        var account = userName?.Trim() ?? "";
        if (name.Length == 0 || name == account) return account;
        return account.Length == 0 ? name : $"{name}（{account}）";
    }

    private sealed record BoardRange(BoardPerson[] People, IQueryable<MarketingPlan> Plans)
    {
        public IQueryable<MarketingPlan> At(MarketingPeriod period) => Plans.Where(p => p.Kind == period.Kind && p.Start == period.Start);
        public IQueryable<MarketingPlan> FilledPlans(MarketingPeriod period) => At(period).Where(p => p.Version != 0);
    }

    private async Task<BoardRange> LoadRange(IQueryable<UserInfo> users, CancellationToken token)
    {
        var people = await users.OrderBy(u => u.RealName).ThenBy(u => u.UserName).ThenBy(u => u.Id)
            .Select(u => new BoardPerson(u.Id, DisplayName(u.RealName, u.UserName))).ToArrayAsync(token);
        var userIds = people.Select(u => u.Id).ToArray();
        return new(people, db.MarketingPlans.AsNoTracking().Where(p => userIds.Contains(p.UserId)));
    }

    private async Task<BoardRange?> Resolve(MarketingBoardSelection selection, CancellationToken token)
    {
        var access = await MarketingAccess.ForActor(db, actorId, token);
        if (access == null) return null;
        if (selection.GroupId is not Guid groupId)
            return await LoadRange(ActiveUsers.Where(u => u.Id == actorId), token);

        if (!await Groups(access).AnyAsync(d => d.Id == groupId, token)) return null;
        var users = ActiveUsers.Where(u => u.PrimaryDepartmentId == groupId);
        if (selection.MemberId is Guid memberId) users = users.Where(u => u.Id == memberId);
        var range = await LoadRange(users, token);
        // Empty groups are valid, but a requested member must belong to this group even for admins.
        return selection.MemberId != null && range.People.Length == 0 ? null : range;
    }

    public async Task<MarketingBoardOverview?> Overview(MarketingPeriod week, Guid? groupId, CancellationToken token)
    {
        var access = await MarketingAccess.ForActor(db, actorId, token);
        if (access == null) return null;
        var users = ActiveUsers;
        var groups = await Groups(access).Select(d => new
        {
            d.Id, d.Name,
            HasPeers = groupId == null && users.Any(u => u.PrimaryDepartmentId == d.Id && u.Id != actorId)
        }).ToArrayAsync(token);
        if (groupId != null && !groups.Any(g => g.Id == groupId)) return null;
        // Admins prefer a team with other people over a primary group containing only themselves.
        groupId ??= groups.OrderByDescending(g => access.IsAdmin && g.HasPeers)
            .ThenByDescending(g => g.Id == access.PrimaryGroupId).ThenByDescending(g => g.HasPeers).FirstOrDefault()?.Id;

        // Include the viewer once in each batch, even when the selected group does not contain them.
        var selected = users.Where(u => u.Id == actorId || (groupId != null && u.PrimaryDepartmentId == groupId));
        var range = await LoadRange(selected, token);
        var periods = week.Hierarchy().ToDictionary(p => p.Kind);
        var year = periods["year"];
        var quarter = periods["quarter"];
        var month = periods["month"];
        // The board always computes live results. Do not load members' private reviews or revision histories.
        var plans = await range.At(year).Concat(range.At(quarter)).Concat(range.At(month)).Concat(range.At(week))
            .Select(p => new BoardPlan(p.Id, p.UserId, p.Kind, p.Start, p.Version, p.ReviewedAt,
                p.OpportunityCount, p.OpportunityAmount, p.PerformanceGoal, p.GrossProfitGoal,
                p.Kind == "week" ? p.Content : MarketingPlan.EmptyContent))
            .ToArrayAsync(token);
        var totals = await planService.PerformanceTotals(plans.Where(p => p.Version != 0)
            .Select(p => new PerformanceRange(p.Id, p.UserId, p.Start, periods[p.Kind].End)).ToArray(), token);
        var summaries = new Dictionary<(Guid UserId, string Kind), MarketingBoardSummary>();
        foreach (var batch in plans.GroupBy(p => p.Kind))
        {
            var filled = batch.Where(p => p.Version != 0).ToArray();
            var metrics = await Metrics(filled, periods[batch.Key], totals, token);
            foreach (var plan in batch)
                summaries[(plan.UserId, plan.Kind)] = plan.Version == 0
                    ? new("pending", null, plan.ReviewedAt) : new("filled", metrics[plan.UserId], plan.ReviewedAt);
        }

        static MarketingBoardPeriod Describe(MarketingPeriod p) => new(p.Kind, p.Start, p.End);
        MarketingBoardSummary Summary(Guid id, string kind) => summaries.GetValueOrDefault((id, kind)) ?? new("missing", null);
        MarketingBoardMember Member(BoardPerson p) => new(p.Id, p.Name,
            Summary(p.Id, "year"), Summary(p.Id, "quarter"), Summary(p.Id, "month"), Summary(p.Id, "week"));
        var personal = Member(range.People.Single(p => p.Id == actorId));
        var isMember = groupId != null && groupId == access.PrimaryGroupId;
        var members = range.People.Where(p => isMember || p.Id != actorId).Select(Member).ToArray();
        return new(groups.Select(g => new MarketingBoardGroup(g.Id, g.Name)).ToArray(), groupId, access.CanUseChannels,
            new(Describe(year), Describe(quarter), Describe(month), Describe(week)), personal, members);
    }

    private IQueryable<SalesProject> Opportunities(Guid[] owners, MarketingPeriod period)
    {
        var from = BusinessDate.StartUtc(period.Start);
        var until = BusinessDate.StartUtc(period.End.AddDays(1));
        return db.SalesProjects.AsNoTracking().Where(p => owners.Contains(p.OwnerId) && p.CreatedAt >= from && p.CreatedAt < until);
    }

    private async Task<Dictionary<Guid, MarketingBoardMetrics>> Metrics(BoardPlan[] plans, MarketingPeriod period,
        IReadOnlyDictionary<Guid, WonAmounts> totals, CancellationToken token)
    {
        if (plans.Length == 0) return [];
        MarketingBoardPerformance Performance(BoardPlan plan) => new(totals[plan.Id].Performance, plan.PerformanceGoal);
        MarketingBoardPerformance GrossProfit(BoardPlan plan) => new(totals[plan.Id].GrossProfit, plan.GrossProfitGoal);
        var query = Opportunities(plans.Select(p => p.UserId).ToArray(), period);
        if (period.Kind != "week")
        {
            var amounts = await query.GroupBy(p => p.OwnerId).Select(g => new { OwnerId = g.Key, Amount = g.Sum(p => p.OpportunityAmount) })
                .ToDictionaryAsync(g => g.OwnerId, g => g.Amount, token);
            // Keep the metrics shape without counting weekly work or opportunities.
            return plans.ToDictionary(p => p.UserId, p => new MarketingBoardMetrics(
                new(0, 0, amounts.GetValueOrDefault(p.UserId), p.OpportunityAmount), Performance(p), GrossProfit(p),
                new(0, 0), new(0, 0)));
        }

        var targets = plans.ToDictionary(p => p.UserId, p => MarketingPlan.ReadTargets(p.Content));
        var opportunities = await query
            .GroupBy(p => p.OwnerId).Select(g => new { OwnerId = g.Key, Count = g.Count(), Amount = g.Sum(p => p.OpportunityAmount) })
            .ToDictionaryAsync(g => g.OwnerId, token);

        // Read each history once, but compare the live stage with each member's own target.
        var projectIds = targets.Values.SelectMany(t => t.Projects).Select(p => p.Id).Distinct().ToArray();
        var projects = projectIds.Length == 0 ? [] : await db.SalesProjects.AsNoTracking().Where(p => projectIds.Contains(p.Id))
            .ToDictionaryAsync(p => p.Id, p => ProjectProgress.From(p, period.Start, period.End), token);
        var breakthroughs = await SelectedBreakthroughs(targets.Values, period, token);

        return plans.ToDictionary(plan => plan.UserId, plan =>
        {
            var actual = opportunities.GetValueOrDefault(plan.UserId);
            var target = targets[plan.UserId];
            return new MarketingBoardMetrics(
                new(actual?.Count ?? 0, plan.OpportunityCount, actual?.Amount ?? 0, plan.OpportunityAmount),
                Performance(plan), GrossProfit(plan),
                new(target.Projects.Count(p => projects.GetValueOrDefault(p.Id).Completed(p)), target.Projects.Length),
                new(target.Breakthroughs.Count(b => breakthroughs.Latest(b) != null), target.Breakthroughs.Length));
        });
    }

    public async Task<MarketingBoardDetails?> Details(MarketingPeriod period, MarketingBoardSelection selection,
        string dimension, CancellationToken token)
    {
        var range = await Resolve(selection, token);
        if (range == null) return null;
        var items = dimension switch
        {
            "opportunities" => await OpportunityDetails(range, period, token),
            "performance" or "grossProfit" => await PerformanceDetails(range, period, dimension, token),
            _ => await WorkDetails(range, period, dimension, token)
        };
        return new(period.Kind, period.Start, period.End, dimension, items);
    }

    private async Task<MarketingBoardDetail[]> OpportunityDetails(BoardRange range, MarketingPeriod period, CancellationToken token)
    {
        var owners = await range.FilledPlans(period).Select(p => p.UserId).ToArrayAsync(token);
        if (owners.Length == 0) return [];
        var names = range.People.ToDictionary(u => u.Id, u => u.Name);
        var projects = from p in Opportunities(owners, period)
            join c in db.Customers on p.CustomerId equals c.Id
            orderby p.CreatedAt descending, p.Id
            select new { p.OwnerId, p.Id, p.Name, p.Code, c.FullName, p.OpportunityAmount, p.CreatedAt };
        var items = new List<MarketingBoardDetail>();
        await foreach (var p in projects.AsAsyncEnumerable().WithCancellation(token))
            items.Add(new("opportunities", p.OwnerId, names[p.OwnerId], p.Id, p.Name, p.Code, p.FullName,
                p.OpportunityAmount, BusinessDate.FromInstant(p.CreatedAt), true));
        return items.ToArray();
    }

    private async Task<MarketingBoardDetail[]> PerformanceDetails(BoardRange range, MarketingPeriod period, string dimension,
        CancellationToken token)
    {
        var ranges = await range.FilledPlans(period)
            .Select(p => new PerformanceRange(p.Id, p.UserId, p.Start, period.End)).ToArrayAsync(token);
        if (ranges.Length == 0) return [];
        var names = range.People.ToDictionary(u => u.Id, u => u.Name);
        var wins = from p in planService.Wins(ranges)
            join c in db.Customers on p.CustomerId equals c.Id
            orderby p.CompletedDate descending, p.Id
            select new { Project = p, c.FullName };
        var items = new List<MarketingBoardDetail>();
        await foreach (var row in wins.AsAsyncEnumerable().WithCancellation(token))
        {
            var p = row.Project;
            if (p.ApprovedAmounts() is { } amounts)
                items.Add(new(dimension, p.OwnerId, names[p.OwnerId], p.Id, p.Name, p.Code, row.FullName,
                    dimension == "grossProfit" ? amounts.GrossProfit : amounts.Performance, p.CompletedDate, true));
        }
        return items.ToArray();
    }

    private sealed record BoardProject(string Name, string Code, string CustomerName, ProjectProgress Progress);

    private async Task<Dictionary<Guid, BoardProject>> SelectedProjects(Guid[] ids, MarketingPeriod period, CancellationToken token)
    {
        if (ids.Length == 0) return [];
        var selected = from p in db.SalesProjects.AsNoTracking()
            join c in db.Customers on p.CustomerId equals c.Id
            where ids.Contains(p.Id)
            select new { Project = p, c.FullName };
        return await selected.ToDictionaryAsync(row => row.Project.Id, row => new BoardProject(row.Project.Name,
            row.Project.Code, row.FullName, ProjectProgress.From(row.Project, period.Start, period.End)), token);
    }

    private Task<BreakthroughProgress> SelectedBreakthroughs(IEnumerable<MarketingTargets> targets,
        MarketingPeriod period, CancellationToken token) =>
        BreakthroughProgress.Load(db, targets.SelectMany(t => t.Breakthroughs), period.Start, period.End, token);

    // Read only this period's plans and batch the live evidence across all authorized owners.
    public async Task<MarketingBoardCompletion?> Completion(MarketingPeriod period, MarketingBoardSelection selection,
        CancellationToken token)
    {
        var range = await Resolve(selection, token);
        if (range == null) return null;
        var plans = await range.FilledPlans(period).Select(p => new MarketingPlan
        {
            Id = p.Id, UserId = p.UserId, Kind = p.Kind, Start = p.Start, Version = p.Version,
            Content = p.Content, ReviewJson = p.ReviewJson, OpportunityCount = p.OpportunityCount,
            OpportunityAmount = p.OpportunityAmount, PerformanceGoal = p.PerformanceGoal, GrossProfitGoal = p.GrossProfitGoal
        }).ToDictionaryAsync(p => p.UserId, token);
        var targets = plans.ToDictionary(pair => pair.Key, pair => pair.Value.Read());
        var projects = await SelectedProjects(targets.Values.SelectMany(t => t.Projects).Select(p => p.Id).Distinct().ToArray(), period, token);
        var breakthroughs = await SelectedBreakthroughs(targets.Values, period, token);
        var owners = plans.Values.Where(p => p.OpportunityCount > 0 && p.ReviewJson != null).Select(p => p.UserId).ToArray();
        var deals = owners.Length == 0 ? [] : await Opportunities(owners, period)
            .Select(p => new { p.OwnerId, p.Id, p.Name, p.CustomerId, p.OpportunityAmount, p.CreatedAt }).ToArrayAsync(token);
        var byOwner = deals.ToLookup(p => p.OwnerId, p => new ReviewDeal(p.Id, p.Name, p.CustomerId, "",
            p.OpportunityAmount, BusinessDate.FromInstant(p.CreatedAt)));
        var items = new List<MarketingBoardWork>();
        foreach (var user in range.People)
        {
            if (!plans.TryGetValue(user.Id, out var plan)) continue;
            var target = targets[user.Id];
            var promotions = target.Projects.Select(p =>
            {
                var current = projects.GetValueOrDefault(p.Id);
                var progress = current?.Progress ?? default;
                return new MarketingProject(p.Id, current?.Name ?? "项目不存在", progress.FollowUpDate, p.CurrentStage,
                    p.TargetStage, p.StagePath, p.Description, progress.ActualStage, progress.Completed(p));
            }).ToArray();
            var visits = target.Breakthroughs.Select(b => new MarketingBreakthrough(b.CustomerId, b.CustomerName,
                b.Contacts, b.Description, breakthroughs.Latest(b))).ToArray();
            // Reuse the editor's version, identity, unique-claim and eligibility checks. Neither the review
            // nor its free text, contact list or private opportunity titles belong in the response.
            var evidence = new PlanEvidence(new(plan.Id, plan.Kind, plan.Start, period.End, plan.Version,
                plan.OpportunityCount, plan.OpportunityAmount, plan.PerformanceGoal, plan.GrossProfitGoal, null, null,
                [], target.OpportunityItems, promotions, visits), byOwner[user.Id].ToArray());
            var decisions = PlanReviewRules.Reuse(evidence, plan.ReadReview())?.ToDictionary(d => (d.Kind, d.Index));
            void Add(string type, int index, string name, string? customer, DateOnly? date, string? category)
            {
                var decision = decisions?.GetValueOrDefault((type, index));
                items.Add(new(user.Id, user.Name, type, index, name, customer, date, category,
                    category != null && !string.IsNullOrWhiteSpace(decision?.Reason)));
            }
            foreach (var (index, opportunity) in target.OpportunityItems.Index())
            {
                var decision = decisions?.GetValueOrDefault(("opportunities", index));
                var deal = decision?.ProjectId is Guid id ? evidence.Deals.First(d => d.Id == id) : null;
                var category = deal != null ? null : decision?.Action is "adjust" or "stop" ? decision.Action : "unmatched";
                Add("opportunities", index, deal?.Name ?? opportunity.CustomerName, deal == null ? null : opportunity.CustomerName,
                    deal?.Date, category);
            }
            foreach (var (index, p) in promotions.Index())
            {
                var category = p.Completed ? null : p.ActualStage == null ? "missingProject" :
                    p.FollowUpDate == null ? "noFollowUp" : "stageBehind";
                Add("projects", index, p.Name, projects.GetValueOrDefault(p.Id)?.CustomerName, p.FollowUpDate, category);
            }
            foreach (var (index, visit) in visits.Index())
            {
                var category = visit.FollowUpDate != null ? null : breakthroughs.HasCoverage(target.Breakthroughs[index])
                    ? "partialBreakthrough" : "noBreakthrough";
                Add("breakthroughs", index, visit.CustomerName, null, visit.FollowUpDate, category);
            }
        }
        return new(period.Kind, period.Start, period.End, items.ToArray());
    }

    private async Task<MarketingBoardDetail[]> WorkDetails(BoardRange range, MarketingPeriod period, string dimension,
        CancellationToken token)
    {
        var targets = await range.FilledPlans(period).Select(p => new { p.UserId, p.Content })
            .ToDictionaryAsync(p => p.UserId, p => MarketingPlan.ReadTargets(p.Content), token);
        if (targets.Count == 0) return [];
        var projects = dimension is "projects" or "execution"
            ? await SelectedProjects(targets.Values.SelectMany(t => t.Projects).Select(p => p.Id).Distinct().ToArray(), period, token)
            : null;
        var breakthroughs = dimension is "breakthroughs" or "execution"
            ? await SelectedBreakthroughs(targets.Values, period, token)
            : null;

        // Expand shared records once per plan, in board member order and then saved target order.
        var items = new List<MarketingBoardDetail>();
        foreach (var user in range.People)
        {
            if (!targets.TryGetValue(user.Id, out var target)) continue;
            if (projects != null)
                foreach (var p in target.Projects)
                {
                    var current = projects.GetValueOrDefault(p.Id);
                    var progress = current?.Progress ?? default;
                    items.Add(new("projects", user.Id, user.Name, p.Id, current?.Name ?? "项目不存在", current?.Code,
                        current?.CustomerName, null, progress.FollowUpDate, progress.Completed(p)));
                }
            if (breakthroughs != null)
                foreach (var b in target.Breakthroughs)
                {
                    var latest = breakthroughs.Latest(b);
                    items.Add(new("breakthroughs", user.Id, user.Name, b.CustomerId, b.CustomerName, null, null, null,
                        latest, latest != null));
                }
        }
        return items.ToArray();
    }
}
