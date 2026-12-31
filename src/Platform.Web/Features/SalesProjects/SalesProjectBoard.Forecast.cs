using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers;
using Platform.Web.Features.DirectorySync;
using Platform.Web.Features.MarketingPlans;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Features.SalesProjects.Models;
using Platform.Web.Security;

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
        Guid actorId, MarketingAccess? access, DateOnly current, DateOnly next, CancellationToken token)
    {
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

    private readonly record struct OrderTotals(decimal? Amount, decimal? Profit, decimal? MarginTimesAmount)
    {
        public static OrderTotals Zero => new(0, 0, 0);
    }

    // Keep the project stream one row per project even when a win owns several orders.
    // A restricted value is null, never a zero that would silently understate the forecast.
    private static async Task<Dictionary<Guid, OrderTotals>> LoadOrders(AppDbContext db, IQueryable<SalesProject> projects,
        ForecastSelection selection, SyncHistory history, bool canReadAmounts, bool admin, CancellationToken token)
    {
        var orders = from p in projects
            where p.Result == "won" && p.CompletedDate >= selection.Current.Start && p.CompletedDate <= selection.Next.End
            join link in db.Set<SalesProjectOrder>() on p.Id equals link.ProjectId
            join order in db.Set<SalesOrder>() on link.OrderId equals order.Id
            join customer in db.Customers on p.CustomerId equals customer.Id
            where order.Active && order.CustomerName == customer.FullName
            select new { p.Id, Amount = canReadAmounts ? order.Amount : null, Fields = admin ? order.WebFields : null };
        var totals = new Dictionary<Guid, OrderTotals>();
        await foreach (var order in orders.AsAsyncEnumerable().WithCancellation(token))
        {
            var prior = totals.GetValueOrDefault(order.Id, OrderTotals.Zero);
            var amount = order.Amount ?? 0m;
            var metrics = admin ? SalesOrder.ReadProfitMetrics(history, order.Fields) : default;
            totals[order.Id] = new(canReadAmounts ? prior.Amount + amount : null,
                admin ? prior.Profit + metrics.Profit : null,
                admin ? prior.MarginTimesAmount + amount * metrics.Margin : null);
        }
        return totals;
    }

    private readonly record struct ForecastTotal(decimal? Amount, int Count);
    private sealed class ProfitBreakdown
    {
        public decimal? Completed { get; set; } = 0;
        public decimal Committed { get; set; }
        public decimal LowRisk { get; set; }
    }

    private sealed class Quarter(MarketingPeriod period, Goals? goals)
    {
        private readonly DateOnly end = period.End;
        public DateOnly Start { get; } = period.Start;
        public decimal? PerformanceGoal => goals?.Performance;
        public decimal? GrossProfitGoal => goals?.GrossProfit;
        public ForecastTotal Completed { get; private set; } = new(0, 0);
        private decimal? marginTimesAmount = 0;
        // Weight the source margins across all orders, not per project or by the tax-inclusive profit ratio.
        public decimal? CompletedGrossMargin => marginTimesAmount is { } sum && Completed.Amount is { } amount
            ? amount == 0 ? 0m : decimal.Round(sum / amount, 2, MidpointRounding.AwayFromZero)
            : null;
        public ForecastTotal Predicted => new(Completed.Amount + Committed.Amount + LowRisk.Amount,
            Completed.Count + Committed.Count + LowRisk.Count);
        public AmountCount Important { get; private set; }
        public ProfitBreakdown ProfitBreakdown { get; } = new();
        public ForecastTotal GrossProfit => new(ProfitBreakdown.Completed + ProfitBreakdown.Committed + ProfitBreakdown.LowRisk,
            Predicted.Count);
        public AmountCount Committed { get; private set; }
        public AmountCount LowRisk { get; private set; }
        public AmountCount OtherSprint { get; private set; }
        public AmountCount HighRisk { get; private set; }
        public AmountCount Pipeline => Committed + LowRisk + OtherSprint + HighRisk;
        public decimal? Gap => (PerformanceGoal - Completed.Amount) / 0.10m - Pipeline.Amount;

        public bool Contains(DateOnly date) => date >= Start && date <= end;

        public void AddWin(OrderTotals orders)
        {
            Completed = new(Completed.Amount + orders.Amount, Completed.Count + 1);
            ProfitBreakdown.Completed += orders.Profit;
            marginTimesAmount += orders.MarginTimesAmount;
        }

        public void AddOpen(Row row)
        {
            if (row.IsImportant) Important += row.Amount;
            switch (row.Status)
            {
                case "committed":
                    Committed += row.Amount;
                    ProfitBreakdown.Committed += row.EstimatedGrossProfit;
                    break;
                case "sprint" when row.IsLowRisk:
                    LowRisk += row.Amount;
                    ProfitBreakdown.LowRisk += row.EstimatedGrossProfit;
                    break;
                case "sprint": OtherSprint += row.Amount; break;
                case "highRisk": HighRisk += row.Amount; break;
                default: throw new InvalidOperationException("未知项目状态");
            }
        }
    }

    private sealed class Forecast(MarketingPeriod week, MarketingPeriod month, Quarter current, Quarter next,
        Dictionary<Guid, OrderTotals> orders)
    {
        public Quarter Current { get; } = current;
        public Quarter Next { get; } = next;
        public AmountCount WeekNew { get; private set; }
        public AmountCount MonthNew { get; private set; }
        public AmountCount CreatedAndWon { get; private set; }
        public AmountCount NextSigning { get; private set; }

        public static async Task<Forecast> Create(AppDbContext db, IQueryable<SalesProject> projects, SalesProjectListQuery filter,
            Guid actorId, DateOnly today, ForecastSelection? selection, SyncHistory history, CancellationToken token)
        {
            selection ??= new(MarketingPeriod.Containing("quarter", today), null);
            var access = await MarketingAccess.ForActor(db, actorId, token);
            var goals = await LoadGoals(db, filter, actorId, access, selection.Current.Start, selection.Next.Start, token);
            var admin = access?.IsAdmin == true;
            var canReadAmounts = admin || await PermissionCatalog.HasGrantAsync(db, actorId, PermissionCatalog.SalesOrdersAccess, token);
            var orders = await LoadOrders(db, projects, selection, history, canReadAmounts, admin, token);
            Quarter WithGoals(MarketingPeriod period) => new(period, goals.GetValueOrDefault(period.Start));
            return new(MarketingPeriod.Containing("week", today), MarketingPeriod.Containing("month", today),
                WithGoals(selection.Current), WithGoals(selection.Next), orders);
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
            if (row.Result == "won" && row.CompletedDate is { } date && At(date) is { } won)
            {
                won.AddWin(orders.GetValueOrDefault(row.Facts.Id, OrderTotals.Zero));
                if (won == Current && Current.Contains(created) && row.Quote.Approved is { } quote) CreatedAndWon += quote.Total;
            }
        }
    }
}
