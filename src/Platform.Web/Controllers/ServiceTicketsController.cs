using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Globalization;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Middlewares;
using Platform.Web.Models.Request.ServiceTickets;
using Platform.Web.Services;
using static Platform.Web.Services.ServiceTicketWrites;

namespace Platform.Web.Controllers;

[ApiController, Route("api/service-tickets"), RequireUser, AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ServiceTicketsController(AppDbContext db, IAntiforgery antiforgery, UserManager<UserInfo> users) : ControllerBase
{
    private const int PageSize = 30;
    private ServiceTicketWrites Writes => new(db, users, this);
    private string Token => antiforgery.GetAndStoreTokens(HttpContext).RequestToken!;
    private IQueryable<ServiceTicket> Tickets => db.ServiceTickets.AsNoTracking().Include(t => t.Customer).ThenInclude(c => c.Alias)
        .Include(t => t.Contact).Include(t => t.FaultHandling).ThenInclude(f => f.ProductLine);
    private IQueryable<ServiceTicketFollowUp> FollowUpQuery(Guid id) => db.ServiceTicketFollowUps.AsNoTracking().Where(f => f.TicketId == id);
    private IQueryable<ServiceTicketLifecycleEvent> HistoryQuery(Guid id) => db.ServiceTicketLifecycleEvents.AsNoTracking().Where(e => e.TicketId == id)
        .OrderByDescending(e => e.OccurredAt).ThenBy(e => e.Id);

    private static ServiceTicketModel Model(ServiceTicket t) => new(t.Id, t.CustomerId, t.Customer.ShortName ?? t.Customer.FullName,
        t.Contact is null ? null : new(t.Contact.Id, t.Contact.Name, t.Contact.Phones, t.Contact.Salutation),
        t.Type, t.StartDate, t.CreatedAt.ToString("O"),
        new(t.FaultHandling.ProblemLevel, t.FaultHandling.ProductLineId, t.FaultHandling.ProductLine.Name),
        t.CompletedAt?.ToString("O"), t.CompletionDetails, Number(t.Number), DisplayNumber(t.Number), t.Title, t.Description,
        t.Customer.FullName, Number(t.Version), t.CreatorName, t.ModifiedByName, t.ModifiedAt.ToString("O"));
    private static FollowUpModel Model(ServiceTicketFollowUp f) => new(f.Id, f.Content, f.AuthorName, f.CreatedAt.ToString("O"),
        f.FollowUpDate, f.TimeSlots, f.HandlingMethod, f.TravelHours, f.ModifiedByName, f.ModifiedAt?.ToString("O"));
    private static int ClampPage(int page, int total) => Math.Min(page, total == 0 ? 1 : (total - 1) / PageSize + 1);
    private static bool ParseDateFilter(string? input, out DateOnly date)
    {
        date = default;
        return input is null || DateOnly.TryParseExact(input, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out date) && date > DateOnly.MinValue;
    }
    private ObjectResult Fail(int status, string code, string message, string? field = null, object? details = null) =>
        Error(HttpContext, status, code, message, field, details);
    private ObjectResult Invalid(string field, string message) => Fail(400, "validation_failed", message, field);
    private ObjectResult MissingTicket() => Fail(404, "ticket_not_found", "工单不存在。");
    private ObjectResult MissingFollowUp() => Fail(404, "follow_up_not_found", "跟进记录不存在。");

    [HttpGet]
    public async Task<IActionResult> List(CancellationToken ct, [FromQuery, Range(1, int.MaxValue)] int page = 1,
        [FromQuery, StringLength(120)] string? q = null, string status = "all", Guid? productLineId = null,
        string? priority = null, string? startFrom = null, string? startTo = null)
    {
        if (status is not ("all" or "active" or "completed")) return Invalid("status", "工单状态无效。");
        if (priority is not (null or "P1" or "P2" or "P3" or "P4")) return Invalid("priority", "问题等级无效。");
        if (productLineId == Guid.Empty) return Invalid("productLineId", "产品线编号无效。");
        if (!ParseDateFilter(startFrom, out var from)) return Invalid("startFrom", "请输入有效的起始日期，格式为年-月-日。");
        if (!ParseDateFilter(startTo, out var to)) return Invalid("startTo", "请输入有效的结束日期，格式为年-月-日。");
        if (startFrom is not null && startTo is not null && from > to) return Invalid("startTo", "结束日期不得早于起始日期。");
        var query = Tickets;
        if (status != "all") query = query.Where(t => (t.CompletedAt == null) == (status == "active"));
        if (productLineId is { } product) query = query.Where(t => t.FaultHandling.ProductLineId == product);
        if (priority is not null)
        {
            var levels = FaultHandlingCatalog.Levels.Where(l => l.Priority == priority).Select(l => l.Value).ToArray();
            query = query.Where(t => levels.Contains(t.FaultHandling.ProblemLevel));
        }
        if (startFrom is not null) query = query.Where(t => t.StartDate >= from);
        if (startTo is not null) query = query.Where(t => t.StartDate <= to);
        if (q?.Trim() is { Length: > 0 } term)
        {
            var pattern = $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
            var prefixed = term.StartsWith("ST-", StringComparison.OrdinalIgnoreCase);
            var digits = prefixed ? term[3..] : term;
            var number = long.TryParse(digits, NumberStyles.None, CultureInfo.InvariantCulture, out var candidate) && candidate > 0 &&
                (!prefixed || string.Equals(term, DisplayNumber(candidate), StringComparison.OrdinalIgnoreCase)) ? candidate : 0;
            query = number > 0 ? query.Where(t => t.Number == number) : query.Where(t => EF.Functions.ILike(t.Title, pattern, "\\") ||
                EF.Functions.ILike(t.Customer.FullName, pattern, "\\") || t.Customer.Alias != null && EF.Functions.ILike(t.Customer.Alias.Name, pattern, "\\"));
        }
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var total = await query.CountAsync(ct);
        page = ClampPage(page, total);
        var items = await query.OrderByDescending(t => t.CreatedAt).ThenBy(t => t.Id).Skip((page - 1) * PageSize).Take(PageSize).ToArrayAsync(ct);
        return Ok(new TicketListModel(items.Select(Model).ToArray(), total, page, Token, BusinessDate.Today));
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Details(Guid id, CancellationToken ct)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        var ticket = await Tickets.SingleOrDefaultAsync(t => t.Id == id, ct);
        if (ticket is null) return MissingTicket();
        var today = BusinessDate.Today;
        var followUps = FollowUpQuery(id);
        var count = await followUps.CountAsync(ct);
        var earliest = await followUps.MinAsync(f => (DateOnly?)f.FollowUpDate, ct);
        var todayId = await followUps.Where(f => f.FollowUpDate == today).Select(f => (Guid?)f.Id).SingleOrDefaultAsync(ct);
        var completedByName = ticket.CompletedAt is null ? null : await HistoryQuery(id).Where(e => e.Type == "completed").Select(e => e.ActorName).FirstOrDefaultAsync(ct);
        var etag = Etag(ticket);
        Response.Headers.ETag = etag;
        return Ok(new TicketDetailsModel(Model(ticket), Token, etag, today, count, earliest, todayId, completedByName));
    }

    [HttpGet("options/problem-levels")]
    public ProblemLevelOption[] ProblemLevels() => FaultHandlingCatalog.Levels;

    [HttpGet("options/customers")]
    public async Task<CustomerChoiceModel[]> Customers(CancellationToken ct, [FromQuery, StringLength(200)] string? search = null, Guid? selectedId = null)
    {
        var all = db.Customers.AsNoTracking();
        var query = all;
        if (search?.Trim() is { Length: > 0 } text) query = query.Where(c => c.FullName.Contains(text) || c.Alias != null && c.Alias.Name.Contains(text));
        var items = await query.OrderBy(c => c.FullName).ThenBy(c => c.Id).Take(30)
            .Select(c => new CustomerChoiceModel(c.Id, c.Alias == null ? c.FullName : c.Alias.Name, c.FullName)).ToListAsync(ct);
        if (selectedId is { } id && items.All(c => c.Id != id))
        {
            var selected = await all.Where(c => c.Id == id).Select(c => new CustomerChoiceModel(c.Id, c.Alias == null ? c.FullName : c.Alias.Name, c.FullName)).SingleOrDefaultAsync(ct);
            if (selected is not null) items.Add(selected);
        }
        return items.ToArray();
    }

    [HttpGet("options/contacts")]
    public async Task<ContactChoiceModel[]> Contacts(Guid customerId, CancellationToken ct,
        [FromQuery, StringLength(200)] string? search = null, Guid? selectedId = null)
    {
        var all = db.CustomerContacts.AsNoTracking().Where(c => c.CustomerId == customerId);
        var query = all;
        if (search?.Trim() is { Length: > 0 } text) query = query.Where(c => c.Name.Contains(text) || c.Salutation != null && c.Salutation.Contains(text));
        var items = await query.OrderBy(c => c.Name).ThenBy(c => c.Id).Take(30)
            .Select(c => new ContactChoiceModel(c.Id, c.Name, c.Phones, c.Salutation)).ToListAsync(ct);
        if (selectedId is { } id && items.All(c => c.Id != id))
        {
            var selected = await all.Where(c => c.Id == id).Select(c => new ContactChoiceModel(c.Id, c.Name, c.Phones, c.Salutation)).SingleOrDefaultAsync(ct);
            if (selected is not null) items.Add(selected);
        }
        return items.ToArray();
    }

    [HttpPost]
    public Task<IActionResult> Create(CreateServiceTicketInput input, CancellationToken ct) => SaveTicket(null, input, ct);

    [HttpPut("{id:guid}")]
    public Task<IActionResult> Edit(Guid id, CreateServiceTicketInput input, CancellationToken ct) => SaveTicket(id, input, ct);

    private Task<IActionResult> SaveTicket(Guid? id, CreateServiceTicketInput raw, CancellationToken ct)
    {
        var input = raw with { Title = TicketText.Title(raw.Title ?? ""), Description = TicketText.Normalize(raw.Description ?? "") };
        return Writes.Apply(id is null ? "ticket.create" : "ticket.update", id, null, input, true, async (existing, actor) =>
        {
            var ticket = existing ?? new ServiceTicket { CreatedAt = actor.Now, ModifiedAt = actor.Now, CreatorId = actor.Id, CreatorName = actor.Name, FaultHandling = new() };
            if (!await db.Customers.AnyAsync(c => c.Id == input.CustomerId, ct))
                return new(ticket, Failure: Fail(400, "reference_invalid", "请选择有效的客户。", "customerId"));
            if (input.ContactId is { } contact && !await db.CustomerContacts.AnyAsync(c => c.Id == contact && c.CustomerId == input.CustomerId, ct))
                return new(ticket, Failure: Fail(400, "reference_invalid", "该联系人不属于所选客户。", "contactId"));
            var fault = input.FaultHandling!;
            if (!await db.ProductLines.AnyAsync(p => p.Id == fault.ProductLineId, ct))
                return new(ticket, Failure: Fail(400, "reference_invalid", "请选择有效的产品线。", "faultHandling.productLineId"));
            if (existing is not null)
            {
                if (await FollowUpQuery(ticket.Id).AnyAsync(f => f.FollowUpDate < input.StartDate, ct))
                    return new(ticket, Failure: Invalid("startDate", "开始日期不得晚于最早跟进日期。"));
                await db.Entry(ticket).Reference(t => t.FaultHandling).LoadAsync(ct);
            }
            ticket.Title = input.Title!;
            ticket.Description = input.Description!;
            ticket.CustomerId = input.CustomerId;
            ticket.ContactId = input.ContactId;
            ticket.StartDate = input.StartDate;
            ticket.FaultHandling.ProblemLevel = fault.ProblemLevel;
            ticket.FaultHandling.ProductLineId = fault.ProductLineId;
            if (existing is null) db.ServiceTickets.Add(ticket);
            return new(ticket);
        }, ct);
    }

    [HttpDelete("{id:guid}")]
    public Task<IActionResult> Delete(Guid id, CancellationToken ct) => Writes.Apply("ticket.delete", id, null, null, null, (existing, _) =>
    {
        var ticket = existing!;
        if (!string.Equals(Request.Headers["X-Ticket-Confirmation"].ToString().Trim(), DisplayNumber(ticket.Number), StringComparison.OrdinalIgnoreCase))
            return Task.FromResult(new Change(ticket, Failure: Invalid("confirmation", "请输入完整工单编号。")));
        db.ServiceTickets.Remove(ticket);
        return Task.FromResult(new Change(ticket));
    }, ct);

    [HttpPost("{id:guid}/complete")]
    public Task<IActionResult> Complete(Guid id, CompleteTicketInput input, CancellationToken ct) => Transition(id, input.CompletionDetails, true, ct);

    [HttpPost("{id:guid}/reopen")]
    public Task<IActionResult> Reopen(Guid id, ReopenTicketInput input, CancellationToken ct) => Transition(id, input.Reason, false, ct);

    private Task<IActionResult> Transition(Guid id, string raw, bool complete, CancellationToken ct)
    {
        var details = TicketText.Normalize(raw);
        if (details.Length == 0 || details.Length > (complete ? 4000 : 1000) || details.Contains('\0'))
            return Task.FromResult<IActionResult>(Invalid(complete ? "completionDetails" : "reason", "请输入有效说明，并检查长度。"));
        return Writes.Apply(complete ? "ticket.complete" : "ticket.reopen", id, null, details, complete, async (existing, actor) =>
        {
            var ticket = existing!;
            if (complete && !await FollowUpQuery(id).AnyAsync(ct))
                return new(ticket, Failure: Fail(409, "completion_requires_follow_up", "完结前须至少记录一条跟进。"));
            ticket.CompletedAt = complete ? actor.Now : null;
            ticket.CompletionDetails = complete ? details : null;
            db.ServiceTicketLifecycleEvents.Add(new() { TicketId = id, Type = complete ? "completed" : "reopened",
                OccurredAt = actor.Now, ActorId = actor.Id, ActorName = actor.Name, Details = details, TicketVersion = ticket.Version + 1 });
            return new(ticket);
        }, ct);
    }

    private Task<long?> Version(Guid id, CancellationToken ct) => db.ServiceTickets.AsNoTracking().Where(t => t.Id == id).Select(t => (long?)t.Version).SingleOrDefaultAsync(ct);

    [HttpGet("{id:guid}/history")]
    public async Task<IActionResult> History(Guid id, CancellationToken ct, [FromQuery, Range(1, int.MaxValue)] int page = 1)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        if (await Version(id, ct) is not { } version) return MissingTicket();
        var query = HistoryQuery(id);
        var total = await query.CountAsync(ct);
        page = ClampPage(page, total);
        var events = await query.Skip((page - 1) * PageSize).Take(PageSize).ToArrayAsync(ct);
        return Ok(new { items = events.Select(e => new { e.Id, e.Type, e.ActorName, e.Details, occurredAt = e.OccurredAt.ToString("O"), ticketVersion = Number(e.TicketVersion) }),
            total, page, pageSize = PageSize, ticketVersion = Number(version) });
    }

    [HttpGet("{id:guid}/follow-ups")]
    public async Task<IActionResult> FollowUps(Guid id, CancellationToken ct, [FromQuery, Range(1, int.MaxValue)] int page = 1)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        if (await Version(id, ct) is not { } version) return MissingTicket();
        var query = FollowUpQuery(id);
        var total = await query.CountAsync(ct);
        page = ClampPage(page, total);
        var items = await query.OrderByDescending(f => f.FollowUpDate).ThenBy(f => f.Id).Skip((page - 1) * PageSize).Take(PageSize).ToArrayAsync(ct);
        return Ok(new FollowUpListModel(items.Select(Model).ToArray(), total, page, Number(version)));
    }

    [HttpGet("{id:guid}/follow-ups/dates")]
    public async Task<IActionResult> FollowUpDates(Guid id, CancellationToken ct)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        if (await Version(id, ct) is not { } version) return MissingTicket();
        var items = await FollowUpQuery(id).OrderBy(f => f.FollowUpDate).Select(f => new { date = f.FollowUpDate, followUpId = f.Id }).ToArrayAsync(ct);
        return Ok(new { items, ticketVersion = Number(version), businessToday = BusinessDate.Today });
    }

    [HttpGet("{id:guid}/follow-ups/{followUpId:guid}")]
    public async Task<IActionResult> FollowUp(Guid id, Guid followUpId, CancellationToken ct)
    {
        await using var snapshot = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);
        if (await Version(id, ct) is not { } version) return MissingTicket();
        var query = FollowUpQuery(id);
        var item = await query.SingleOrDefaultAsync(f => f.Id == followUpId, ct);
        if (item is null) return MissingFollowUp();
        var preceding = await query.CountAsync(f => f.FollowUpDate > item.FollowUpDate, ct);
        return Ok(new { item = Model(item), ticketVersion = Number(version), businessToday = BusinessDate.Today, page = preceding / PageSize + 1 });
    }

    [HttpPost("{id:guid}/follow-ups")]
    public Task<IActionResult> AddFollowUp(Guid id, CreateFollowUpInput input, CancellationToken ct) => SaveFollowUp(id, null, input, ct);

    [HttpPut("{id:guid}/follow-ups/{followUpId:guid}")]
    public Task<IActionResult> EditFollowUp(Guid id, Guid followUpId, CreateFollowUpInput input, CancellationToken ct) => SaveFollowUp(id, followUpId, input, ct);

    private Task<IActionResult> SaveFollowUp(Guid id, Guid? followUpId, CreateFollowUpInput raw, CancellationToken ct)
    {
        var input = raw with { Content = TicketText.Normalize(raw.Content), TimeSlots = FollowUpTimeSlots.Values.Where(raw.TimeSlots.Contains).ToArray() };
        return Writes.Apply(followUpId is null ? "follow_up.create" : "follow_up.update", id, followUpId, input, true, async (existing, actor) =>
        {
            var ticket = existing!;
            var item = followUpId is null ? new ServiceTicketFollowUp { TicketId = id, AuthorId = actor.Id, AuthorName = actor.Name, CreatedAt = actor.Now } :
                await db.ServiceTicketFollowUps.SingleOrDefaultAsync(f => f.TicketId == id && f.Id == followUpId, ct);
            if (item is null) return new(ticket, Failure: MissingFollowUp());
            if (input.FollowUpDate < ticket.StartDate || input.FollowUpDate > BusinessDate.Today)
                return new(ticket, Failure: Invalid("followUpDate", "跟进日期须在开始日期和北京时间当天之间。"));
            var occupied = await FollowUpQuery(id).Where(f => f.FollowUpDate == input.FollowUpDate && f.Id != item.Id).Select(f => (Guid?)f.Id).SingleOrDefaultAsync(ct);
            if (occupied is not null) return new(ticket, Failure: Fail(409, "follow_up_date_occupied", "该日期已有跟进。", "followUpDate",
                new { date = input.FollowUpDate, followUpId = occupied, currentVersion = Number(ticket.Version) }));
            var changed = item.Content != input.Content || item.FollowUpDate != input.FollowUpDate || !item.TimeSlots.SequenceEqual(input.TimeSlots) ||
                item.HandlingMethod != input.HandlingMethod || item.TravelHours != input.TravelHours;
            item.Content = input.Content;
            item.FollowUpDate = input.FollowUpDate;
            item.TimeSlots = input.TimeSlots;
            item.HandlingMethod = input.HandlingMethod;
            item.TravelHours = input.TravelHours;
            if (followUpId is null) db.ServiceTicketFollowUps.Add(item);
            else if (changed)
            {
                item.ModifiedAt = actor.Now;
                item.ModifiedById = actor.Id;
                item.ModifiedByName = actor.Name;
            }
            return new(ticket, item.Id);
        }, ct);
    }

    [HttpDelete("{id:guid}/follow-ups/{followUpId:guid}")]
    public Task<IActionResult> DeleteFollowUp(Guid id, Guid followUpId, CancellationToken ct) =>
        Writes.Apply("follow_up.delete", id, followUpId, null, true, async (ticket, _) =>
        {
            var item = await db.ServiceTicketFollowUps.SingleOrDefaultAsync(f => f.TicketId == id && f.Id == followUpId, ct);
            if (item is null) return new(ticket!, Failure: MissingFollowUp());
            db.ServiceTicketFollowUps.Remove(item);
            return new(ticket!, followUpId);
        }, ct);

    [HttpGet("operations/{operationId:guid}")]
    public Task<IActionResult> Operation(Guid operationId, CancellationToken ct) => Writes.Read(operationId, ct);

    [HttpPost("operations/{operationId:guid}/resolve")]
    public Task<IActionResult> Resolve(Guid operationId, CancellationToken ct) => Writes.Resolve(operationId, ct);
}
