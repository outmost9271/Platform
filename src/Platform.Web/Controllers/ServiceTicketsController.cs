using System.ComponentModel.DataAnnotations;
using Platform.Web.Middlewares;
using Platform.Web.Models.Request.ServiceTickets;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace Platform.Web.Controllers;

[ApiController, Route("api/service-tickets"), RequireUser, AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ServiceTicketsController(AppDbContext context, IAntiforgery antiforgery, UserManager<UserInfo> users) : ControllerBase
{
    private IQueryable<ServiceTicket> Query => context.ServiceTickets.AsNoTracking().Include(t => t.Customer).ThenInclude(c => c.Alias)
        .Include(t => t.Contact).Include(t => t.FaultHandling).ThenInclude(f => f.ProductLine);
    private static ServiceTicketModel Model(ServiceTicket ticket) => new(ticket.Id, ticket.CustomerId,
        ticket.Customer.ShortName ?? ticket.Customer.FullName,
        ticket.Contact is null ? null : new(ticket.Contact.Id, ticket.Contact.Name, ticket.Contact.Phones, ticket.Contact.Salutation),
        ticket.Type, ticket.StartDate, ticket.CreatedAt,
        new(ticket.FaultHandling.ProblemLevel, ticket.FaultHandling.ProductLineId, ticket.FaultHandling.ProductLine.Name),
        ticket.WithdrawnAt, ticket.CompletedAt, ticket.CompletionDetails);

    [HttpGet]
    public async Task<TicketListModel> List(CancellationToken token, [FromQuery, Range(1, 1000000)] int page = 1)
    {
        var total = await context.ServiceTickets.CountAsync(token);
        var items = await Query.OrderByDescending(t => t.CreatedAt).ThenBy(t => t.Id).Skip((page - 1) * 30).Take(30).ToArrayAsync(token);
        return new(items.Select(Model).ToArray(), total, page, antiforgery.GetAndStoreTokens(HttpContext).RequestToken!);
    }

    [HttpGet("{id:guid}")]
    public async Task<IActionResult> Details(Guid id, CancellationToken token)
    {
        var ticket = await Query.SingleOrDefaultAsync(t => t.Id == id, token);
        return ticket is null ? NotFound() : Ok(new TicketDetailsModel(Model(ticket), antiforgery.GetAndStoreTokens(HttpContext).RequestToken!));
    }

    [HttpGet("options/problem-levels")]
    public ProblemLevelOption[] ProblemLevels() => FaultHandlingCatalog.Levels;

    [HttpGet("options/customers")]
    public async Task<ChoiceModel[]> Customers(CancellationToken token, [FromQuery, StringLength(200)] string? search = null, Guid? selectedId = null)
    {
        var query = context.Customers.AsNoTracking().Include(c => c.Alias).AsQueryable();
        if (!string.IsNullOrWhiteSpace(search)) query = query.Where(c => c.FullName.Contains(search.Trim()) || c.Alias != null && c.Alias.Name.Contains(search.Trim()));
        var items = await query.OrderBy(c => c.FullName).ThenBy(c => c.Id).Take(30)
            .Select(c => new ChoiceModel(c.Id, c.Alias == null ? c.FullName : c.Alias.Name)).ToListAsync(token);
        if (selectedId is { } id && items.All(c => c.Id != id))
        {
            var selected = await context.Customers.AsNoTracking().Include(c => c.Alias).SingleOrDefaultAsync(c => c.Id == id, token);
            if (selected is not null) items.Add(new(selected.Id, selected.ShortName ?? selected.FullName));
        }
        return items.ToArray();
    }

    [HttpGet("options/contacts")]
    public async Task<ContactChoiceModel[]> Contacts(Guid customerId, CancellationToken token,
        [FromQuery, StringLength(200)] string? search = null, Guid? selectedId = null)
    {
        var query = context.CustomerContacts.AsNoTracking().Where(c => c.CustomerId == customerId);
        if (!string.IsNullOrWhiteSpace(search)) query = query.Where(c => c.Name.Contains(search.Trim()) || c.Salutation != null && c.Salutation.Contains(search.Trim()));
        var items = await query.OrderBy(c => c.Name).ThenBy(c => c.Id).Take(30)
            .Select(c => new ContactChoiceModel(c.Id, c.Name, c.Phones, c.Salutation)).ToListAsync(token);
        if (selectedId is { } id && items.All(c => c.Id != id))
        {
            var selected = await context.CustomerContacts.AsNoTracking().SingleOrDefaultAsync(c => c.Id == id && c.CustomerId == customerId, token);
            if (selected is not null) items.Add(new(selected.Id, selected.Name, selected.Phones, selected.Salutation));
        }
        return items.ToArray();
    }

    [HttpPost]
    public async Task<IActionResult> Create(CreateServiceTicketInput input, CancellationToken token)
    {
        if (!await HasValidReferences(input, token)) return InvalidReferences();
        var ticket = new ServiceTicket
        {
            CustomerId = input.CustomerId, ContactId = input.ContactId, Type = input.Type,
            StartDate = input.StartDate,
            FaultHandling = new FaultHandlingTicket { ProblemLevel = input.FaultHandling!.ProblemLevel, ProductLineId = input.FaultHandling.ProductLineId }
        };
        context.ServiceTickets.Add(ticket);
        try { await context.SaveChangesAsync(token); }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.ForeignKeyViolation })
        { return Conflict(new RequestResponse("The selected data has changed. Refresh and select again.", 409)); }
        return StatusCode(201, Model((await Query.SingleAsync(t => t.Id == ticket.Id, token))));
    }

    private async Task<bool> HasValidReferences(CreateServiceTicketInput input, CancellationToken token) =>
        await context.Customers.AnyAsync(c => c.Id == input.CustomerId, token) &&
        (input.ContactId is not { } contactId || await context.CustomerContacts.AnyAsync(c => c.Id == contactId && c.CustomerId == input.CustomerId, token)) &&
        await context.ProductLines.AnyAsync(p => p.Id == input.FaultHandling!.ProductLineId, token);

    private BadRequestObjectResult InvalidReferences() => BadRequest(new RequestResponse("Select an existing customer, its contact and a product line."));
    private ConflictObjectResult InvalidState() => Conflict(new RequestResponse("The ticket or follow-up state no longer allows this action.", 409));
    private static bool IsActive(ServiceTicket ticket) => ticket.CompletedAt is null && ticket.WithdrawnAt is null;

    // Serialize lifecycle and follow-up changes on the same ticket before checking its current state.
    private async Task<IActionResult> WithLockedTicket(Guid id, CancellationToken token, Func<ServiceTicket, Task<IActionResult>> change)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        var rows = await context.ServiceTickets.FromSql($"""SELECT * FROM "ServiceTickets" WHERE "Id" = {id} FOR UPDATE""").ToListAsync(token);
        if (rows.Count == 0) return NotFound();
        var result = await change(rows[0]);
        try { await context.SaveChangesAsync(token); }
        catch (DbUpdateException e) when (e.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_ServiceTicketFollowUps_TicketId_FollowUpDate" })
        { return Conflict(new RequestResponse("A follow-up already exists for this ticket and date.", 409)); }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.ForeignKeyViolation })
        { return Conflict(new RequestResponse("The selected data has changed. Refresh and select again.", 409)); }
        await transaction.CommitAsync(token);
        return result;
    }

    [HttpPut("{id:guid}")]
    public Task<IActionResult> Edit(Guid id, CreateServiceTicketInput input, CancellationToken token) => WithLockedTicket(id, token, async ticket =>
    {
        if (!IsActive(ticket)) return InvalidState();
        if (!await HasValidReferences(input, token)) return InvalidReferences();
        await context.Entry(ticket).Reference(t => t.FaultHandling).LoadAsync(token);
        ticket.CustomerId = input.CustomerId;
        ticket.ContactId = input.ContactId;
        ticket.StartDate = input.StartDate;
        ticket.FaultHandling.ProblemLevel = input.FaultHandling!.ProblemLevel;
        ticket.FaultHandling.ProductLineId = input.FaultHandling.ProductLineId;
        return NoContent();
    });

    [HttpDelete("{id:guid}")]
    public Task<IActionResult> Delete(Guid id, CancellationToken token) => WithLockedTicket(id, token, ticket =>
    {
        context.ServiceTickets.Remove(ticket);
        return Task.FromResult<IActionResult>(NoContent());
    });

    [HttpPost("{id:guid}/withdraw")]
    public Task<IActionResult> Withdraw(Guid id, CancellationToken token) => WithLockedTicket(id, token, ticket =>
    {
        if (!IsActive(ticket)) return Task.FromResult<IActionResult>(InvalidState());
        ticket.WithdrawnAt = DateTimeOffset.UtcNow;
        return Task.FromResult<IActionResult>(NoContent());
    });

    [HttpPost("{id:guid}/restore")]
    public Task<IActionResult> Restore(Guid id, CancellationToken token) => WithLockedTicket(id, token, ticket =>
    {
        if (ticket.WithdrawnAt is null) return Task.FromResult<IActionResult>(InvalidState());
        ticket.WithdrawnAt = null;
        return Task.FromResult<IActionResult>(NoContent());
    });

    [HttpPost("{id:guid}/complete")]
    public Task<IActionResult> Complete(Guid id, CompleteTicketInput input, CancellationToken token) => WithLockedTicket(id, token, ticket =>
    {
        if (!IsActive(ticket)) return Task.FromResult<IActionResult>(InvalidState());
        ticket.CompletedAt = DateTimeOffset.UtcNow;
        ticket.CompletionDetails = input.CompletionDetails.Trim();
        return Task.FromResult<IActionResult>(NoContent());
    });

    [HttpPost("{id:guid}/reopen")]
    public Task<IActionResult> Reopen(Guid id, CancellationToken token) => WithLockedTicket(id, token, ticket =>
    {
        if (ticket.CompletedAt is null) return Task.FromResult<IActionResult>(InvalidState());
        ticket.CompletedAt = null;
        ticket.CompletionDetails = null;
        return Task.FromResult<IActionResult>(NoContent());
    });

    [HttpGet("{id:guid}/follow-ups")]
    public async Task<IActionResult> FollowUps(Guid id, CancellationToken token, [FromQuery, Range(1, 1000000)] int page = 1)
    {
        if (!await context.ServiceTickets.AnyAsync(t => t.Id == id, token)) return NotFound();
        var query = context.ServiceTicketFollowUps.AsNoTracking().Where(f => f.TicketId == id);
        var total = await query.CountAsync(token);
        var items = await query.OrderByDescending(f => f.FollowUpDate)
            .ThenByDescending(f => f.CreatedAt).ThenBy(f => f.Id).Skip((page - 1) * 30).Take(30)
            .Select(f => new FollowUpModel(f.Id, f.Content, f.AuthorName, f.CreatedAt,
                f.FollowUpDate, f.TimeSlots, f.HandlingMethod, f.TravelHours, f.WithdrawnAt)).ToArrayAsync(token);
        return Ok(new FollowUpListModel(items, total, page));
    }

    [HttpGet("{id:guid}/follow-ups/dates")]
    public async Task<IActionResult> FollowUpDates(Guid id, CancellationToken token)
    {
        if (!await context.ServiceTickets.AnyAsync(t => t.Id == id, token)) return NotFound();
        return Ok(await context.ServiceTicketFollowUps.AsNoTracking()
            .Where(f => f.TicketId == id)
            .OrderBy(f => f.FollowUpDate).Select(f => f.FollowUpDate).ToArrayAsync(token));
    }

    [HttpPost("{id:guid}/follow-ups")]
    public Task<IActionResult> AddFollowUp(Guid id, CreateFollowUpInput input, CancellationToken token) => WithLockedTicket(id, token, async ticket =>
    {
        if (!IsActive(ticket)) return InvalidState();
        var user = (await users.GetUserAsync(User))!;
        var followUp = new ServiceTicketFollowUp { TicketId = id, AuthorId = user.Id,
            AuthorName = string.IsNullOrWhiteSpace(user.RealName) ? user.UserName ?? "用户" : user.RealName };
        ApplyFollowUp(followUp, input);
        context.ServiceTicketFollowUps.Add(followUp);
        return StatusCode(201, new FollowUpModel(followUp.Id, followUp.Content, followUp.AuthorName, followUp.CreatedAt,
            followUp.FollowUpDate, followUp.TimeSlots, followUp.HandlingMethod, followUp.TravelHours, followUp.WithdrawnAt));
    });

    private static void ApplyFollowUp(ServiceTicketFollowUp followUp, CreateFollowUpInput input)
    {
        followUp.Content = input.Content.Trim();
        followUp.FollowUpDate = input.FollowUpDate;
        followUp.TimeSlots = FollowUpTimeSlots.Values.Where(input.TimeSlots.Contains).ToArray();
        followUp.HandlingMethod = input.HandlingMethod;
        followUp.TravelHours = input.TravelHours;
    }

    private Task<IActionResult> ChangeFollowUp(Guid id, Guid followUpId, CancellationToken token, Func<ServiceTicketFollowUp, IActionResult> change) =>
        WithLockedTicket(id, token, async ticket =>
        {
            if (!IsActive(ticket)) return InvalidState();
            var item = await context.ServiceTicketFollowUps.SingleOrDefaultAsync(f => f.TicketId == id && f.Id == followUpId, token);
            return item is null ? NotFound() : change(item);
        });

    [HttpPut("{id:guid}/follow-ups/{followUpId:guid}")]
    public Task<IActionResult> EditFollowUp(Guid id, Guid followUpId, CreateFollowUpInput input, CancellationToken token) =>
        ChangeFollowUp(id, followUpId, token, item =>
        {
            if (item.WithdrawnAt is not null) return InvalidState();
            ApplyFollowUp(item, input);
            return NoContent();
        });

    [HttpPost("{id:guid}/follow-ups/{followUpId:guid}/withdraw")]
    public Task<IActionResult> WithdrawFollowUp(Guid id, Guid followUpId, CancellationToken token) =>
        ChangeFollowUp(id, followUpId, token, item =>
        {
            if (item.WithdrawnAt is not null) return InvalidState();
            item.WithdrawnAt = DateTimeOffset.UtcNow;
            return NoContent();
        });

    [HttpPost("{id:guid}/follow-ups/{followUpId:guid}/restore")]
    public Task<IActionResult> RestoreFollowUp(Guid id, Guid followUpId, CancellationToken token) =>
        ChangeFollowUp(id, followUpId, token, item =>
        {
            if (item.WithdrawnAt is null) return InvalidState();
            item.WithdrawnAt = null;
            return NoContent();
        });

    [HttpDelete("{id:guid}/follow-ups/{followUpId:guid}")]
    public Task<IActionResult> DeleteFollowUp(Guid id, Guid followUpId, CancellationToken token) =>
        ChangeFollowUp(id, followUpId, token, item =>
        {
            context.ServiceTicketFollowUps.Remove(item);
            return NoContent();
        });
}
