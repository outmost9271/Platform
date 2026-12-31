using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers;
using Platform.Web.Features.MarketingPlans;
using Platform.Web.Features.SalesProjects.Models;

namespace Platform.Web.Features.SalesProjects;

internal static partial class SalesProjectBoard
{
    internal sealed record ForecastSelection(MarketingPeriod Current, CustomerRecordRange? SigningRange)
    {
        // The validated range excludes DateOnly.MaxValue; the next quarter may end there.
        public MarketingPeriod Next { get; } = new("quarter", Current.End.AddDays(1));

        public static ForecastSelection? From(CustomerRecordRange range, string dateField, DateOnly today)
        {
            var quarter = MarketingPeriod.Containing("quarter", range.From);
            if (range.From != quarter.Start || range.To != quarter.End)
            {
                var year = MarketingPeriod.Containing("year", range.From);
                if (range.From != year.Start || range.To != year.End) return null;
                quarter = MarketingPeriod.Containing("quarter", new(year.Start.Year, today.Month, 1));
            }
            return new(quarter, dateField == "expectedSigningDate" ? range : null);
        }
    }

    private sealed record Goals(decimal Performance, decimal GrossProfit);

    private static async Task<Dictionary<DateOnly, Goals>> LoadGoals(AppDbContext db, SalesProjectListQuery filter,
        Guid actorId, DateOnly current, DateOnly next, CancellationToken token)
    {
        var access = await MarketingAccess.ForActor(db, actorId, token);
        if (access == null) return [];

        // Authorize the entire selection, even people without a matching project or a filled plan.
        var groups = access.VisibleGroups(db, actorId);
        var owners = MarketingAccess.ActiveUsers(db).Select(u => new {
            u.Id, Visible = access.IsAdmin || u.Id == actorId || groups.Any(d => d.Id == u.PrimaryDepartmentId)
        });
        if (filter.OwnerId.Length > 0)
        {
            owners = owners.Where(u => filter.OwnerId.Contains(u.Id));
            if (await owners.CountAsync(u => u.Visible, token) != filter.OwnerId.Distinct().Count()) return [];
        }
        else if (!filter.Mine && !access.IsAdmin && await owners.AnyAsync(u => !u.Visible, token)) return [];
        if (filter.Mine) owners = owners.Where(u => u.Id == actorId);

        var goals = from p in db.MarketingPlans
            join owner in owners on p.UserId equals owner.Id
            where p.Kind == "quarter" && (p.Start == current || p.Start == next) && p.Version != 0
            group p by p.Start into g
            select new { Start = g.Key, Performance = g.Sum(p => p.PerformanceGoal),
                GrossProfit = g.Sum(p => (decimal)p.GrossProfitGoal) };
        return await goals.ToDictionaryAsync(g => g.Start, g => new Goals(g.Performance, g.GrossProfit), token);
    }

    private sealed class Quarter(MarketingPeriod period, Goals? goals)
    {
        private readonly DateOnly end = period.End;
        public DateOnly Start { get; } = period.Start;
        public decimal? PerformanceGoal => goals?.Performance;
        public decimal? GrossProfitGoal => goals?.GrossProfit;
        public AmountCount Completed { get; private set; }
        public AmountCount Predicted => Completed + Committed + LowRisk;
        public AmountCount Important { get; private set; }
        public AmountCount GrossProfit { get; private set; }
        public AmountCount Committed { get; private set; }
        public AmountCount LowRisk { get; private set; }
        public AmountCount OtherSprint { get; private set; }
        public AmountCount HighRisk { get; private set; }
        public AmountCount Pipeline => Committed + LowRisk + OtherSprint + HighRisk;
        public decimal? Gap => (PerformanceGoal - Completed.Amount) / 0.10m - Pipeline.Amount;

        public bool Contains(DateOnly date) => date >= Start && date <= end;

        private void AddProfit(ProjectQuote? quote)
        {
            if (quote != null) GrossProfit += quote.Total - quote.CostTotal;
        }

        public void AddWin(ProjectQuote quote)
        {
            Completed += quote.Total;
            AddProfit(quote);
        }

        public void AddOpen(Row row)
        {
            if (row.IsImportant) Important += row.Amount;
            switch (row.Status)
            {
                case "committed": Committed += row.Amount; break;
                case "sprint" when row.IsLowRisk: LowRisk += row.Amount; break;
                case "sprint": OtherSprint += row.Amount; return;
                case "highRisk": HighRisk += row.Amount; return;
                default: throw new InvalidOperationException("未知项目状态");
            }
            // Only predicted projects with an effective quote contribute to profit coverage.
            AddProfit(row.Quote.Approved);
        }
    }

    private sealed class Forecast(MarketingPeriod week, MarketingPeriod month, Quarter current, Quarter next)
    {
        public Quarter Current { get; } = current;
        public Quarter Next { get; } = next;
        public AmountCount WeekNew { get; private set; }
        public AmountCount MonthNew { get; private set; }
        public AmountCount CreatedAndWon { get; private set; }
        public AmountCount NextSigning { get; private set; }

        public static async Task<Forecast> Create(AppDbContext db, SalesProjectListQuery filter, Guid actorId,
            DateOnly today, ForecastSelection? selection, CancellationToken token)
        {
            selection ??= new(MarketingPeriod.Containing("quarter", today), null);
            var goals = await LoadGoals(db, filter, actorId, selection.Current.Start, selection.Next.Start, token);
            Quarter WithGoals(MarketingPeriod period) => new(period, goals.GetValueOrDefault(period.Start));
            return new(MarketingPeriod.Containing("week", today), MarketingPeriod.Containing("month", today),
                WithGoals(selection.Current), WithGoals(selection.Next));
        }

        private Quarter? At(DateOnly date) => Current.Contains(date) ? Current : Next.Contains(date) ? Next : null;

        public void Add(Row row, bool inRange)
        {
            var created = BusinessDate.FromInstant(row.CreatedAt);
            if (inRange && created >= week.Start && created <= week.End) WeekNew += row.Amount;
            if (inRange && created >= month.Start && created <= month.End) MonthNew += row.Amount;

            var signing = At(row.SigningDate);
            if (signing == Next) NextSigning += row.Amount;
            if (row.Result == "open") signing?.AddOpen(row);
            if (row.Result == "won" && row.Quote.Approved is { } quote && row.CompletedDate is { } date && At(date) is { } won)
            {
                won.AddWin(quote);
                if (won == Current && Current.Contains(created)) CreatedAndWon += quote.Total;
            }
        }
    }
}
