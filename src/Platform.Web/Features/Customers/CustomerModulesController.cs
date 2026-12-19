using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Customers;

[ApiController]
[Route("api/customers/{customerId:guid}")]
[RequireUser]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[AutoValidateAntiforgeryToken]
[ApiAntiforgeryFailure]
public sealed class CustomerModulesController(AppDbContext context, IAntiforgery antiforgery) : ControllerBase
{
    private Guid ActorId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet]
    public async Task<IActionResult> Details(Guid customerId, CancellationToken token)
    {
        await using var snapshot = await context.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var (canReadProjects, canReadChannels) = await context.GetCustomerReadAccess(ActorId, token);
        var result = await context.Customers.AsNoTracking().AsSingleQuery().Where(c => c.Id == customerId)
            .Select(c => new
            {
                Customer = new CustomerModel(c.Id, c.FullName, c.Alias == null ? null : c.Alias.Name, c.RegistrationStatus),
                Counts = new CustomerRecordCounts(
                    context.CustomerContacts.Count(contact => contact.CustomerId == c.Id),
                    canReadProjects ? context.SalesProjects.Count(project => project.CustomerId == c.Id) : null,
                    context.ServiceTickets.Count(ticket => ticket.CustomerId == c.Id),
                    context.CustomerFollowUps.Count(entry => entry.CustomerId == c.Id)),
                Channels = context.CustomerChannels.Where(link => canReadChannels && link.CustomerId == c.Id)
                    .OrderBy(link => link.Channel.FullName)
                    .Select(link => new ChannelOptionModel(link.ChannelId, link.Channel.FullName)).ToArray()
            }).SingleOrDefaultAsync(token);
        await snapshot.CommitAsync(token);
        return result is null ? Missing() : Ok(new CustomerDetailsModel(result.Customer,
            antiforgery.GetAndStoreTokens(HttpContext).RequestToken!, result.Counts, canReadChannels ? result.Channels : null));
    }

    [HttpGet("overview")]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CustomerOverviewModel>> Overview(Guid customerId, CancellationToken token,
        [FromQuery] string? from = null, [FromQuery] string? to = null)
    {
        if (!CustomerRecordRange.TryParse(from, to, out var range)) return BadRequest();
        await using var snapshot = await context.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        if (!await context.Customers.AnyAsync(c => c.Id == customerId, token)) return Missing();
        var (canReadProjects, canReadChannels) = await context.GetCustomerReadAccess(ActorId, token);
        var overview = new CustomerOverviewQuery(context, customerId, range, BusinessDate.Today);
        var result = await overview.Read(canReadProjects, canReadChannels, token);
        await snapshot.CommitAsync(token);
        return result;
    }

    [HttpPut("base")]
    public async Task<IActionResult> EditBase(Guid customerId, CustomerBaseInput input, CancellationToken token)
    {
        var customer = await context.Customers.Include(c => c.Alias).SingleOrDefaultAsync(c => c.Id == customerId, token);
        if (customer is null) return Missing();
        customer.FullName = input.FullName.Trim();
        customer.RegistrationStatus = input.RegistrationStatus;
        try { await context.SaveChangesAsync(token); }
        catch (DbUpdateConcurrencyException) { return Missing(); }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_Customers_FullName" })
        {
            return Conflict(new RequestResponse("A customer with this full name already exists.", 409));
        }
        return Ok(CustomerModel.FromCustomer(customer));
    }

    [HttpPut("alias")]
    public async Task<IActionResult> SaveAlias(Guid customerId, CustomerAliasInput input, CancellationToken token)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        if (!await LockCustomer(customerId, token)) return Missing();
        var name = input.Name?.Trim();
        if (string.IsNullOrEmpty(name))
            await context.CustomerAliases.Where(a => a.CustomerId == customerId).ExecuteDeleteAsync(token);
        else
            await context.Database.ExecuteSqlAsync($"""
                INSERT INTO "CustomerAliases" ("CustomerId", "Name") VALUES ({customerId}, {name})
                ON CONFLICT ("CustomerId") DO UPDATE SET "Name" = EXCLUDED."Name"
                """, token);
        await transaction.CommitAsync(token);
        return NoContent();
    }

    [HttpPut("channels"), RequirePermission(PermissionCatalog.ChannelsAccess)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<RequestResponse<ChannelOptionModel[]>>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<ChannelOptionModel[]>> SaveChannels(Guid customerId, CustomerChannelsInput input, CancellationToken token)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        if (!await LockCustomer(customerId, token)) return Missing();

        // Lock both sets in a stable order. FOR UPDATE also serializes new references using FK key-share locks.
        var ids = input.ChannelIds;
        var requested = ids.ToHashSet();
        var affected = await context.Channels.FromSql($"""
            SELECT c.* FROM "Channels" c
            WHERE c."Id" = ANY({ids}) OR c."Id" IN (
                SELECT "ChannelId" FROM "CustomerChannels" WHERE "CustomerId" = {customerId})
            ORDER BY c."Id" FOR UPDATE
            """).OrderBy(c => c.FullName).Select(c => new ChannelOptionModel(c.Id, c.FullName)).ToArrayAsync(token);
        var channels = affected.Where(c => requested.Contains(c.Id)).ToArray();
        if (requested.Contains(Guid.Empty) || channels.Length != ids.Length)
            return BadRequest(new RequestResponse("Select valid channels without duplicates.", StatusCodes.Status400BadRequest));

        // A separate read after acquiring the locks sees references committed while we waited.
        var removed = affected.Where(c => !requested.Contains(c.Id)).Select(c => c.Id).ToArray();
        if (removed.Length > 0)
        {
            var referenced = await ReferencedChannels(customerId, removed, token);
            if (referenced.Count > 0)
                return Conflict(new RequestResponse<ChannelOptionModel[]>("Channels still in use cannot be unlinked.",
                    affected.Where(c => referenced.Contains(c.Id)).ToArray(), StatusCodes.Status409Conflict));
        }

        await context.Database.ExecuteSqlAsync($"""
            DELETE FROM "CustomerChannels" WHERE "CustomerId" = {customerId} AND NOT ("ChannelId" = ANY({ids}));
            INSERT INTO "CustomerChannels" ("CustomerId", "ChannelId")
                SELECT {customerId}, unnest({ids}) ON CONFLICT ("CustomerId", "ChannelId") DO NOTHING;
            """, token);
        await transaction.CommitAsync(token);
        return channels;
    }

    private Task<HashSet<Guid>> ReferencedChannels(Guid customerId, Guid[] removed, CancellationToken token) =>
        context.Database.SqlQuery<Guid>($"""
            SELECT candidate.id AS "Value" FROM unnest({removed}) AS candidate(id)
            WHERE EXISTS (SELECT FROM "CustomerChannels" l WHERE l."ChannelId" = candidate.id AND l."CustomerId" <> {customerId})
               OR EXISTS (SELECT FROM "SalesProjects" p WHERE candidate.id = ANY(p."ChannelIds")
                          OR (p."Content"::jsonb -> 'followUps') @> jsonb_build_array(jsonb_build_object(
                              'channels', jsonb_build_array(jsonb_build_object('id', candidate.id)))))
               OR EXISTS (SELECT FROM "CustomerFollowUps" f WHERE f."FollowUpType" = {CustomerFollowUp.OpportunitySource}
                          AND candidate.id = ANY(f."TargetIds"))
               OR EXISTS (SELECT FROM "ChannelContacts" c WHERE c."ChannelId" = candidate.id)
               OR EXISTS (SELECT FROM "ChannelFollowUps" f WHERE f."ChannelId" = candidate.id)
               OR EXISTS (SELECT FROM "MarketingPlans" p WHERE p."Kind" = 'week'
                          AND (p."Content"::jsonb -> 'channels') @> jsonb_build_array(jsonb_build_object('id', candidate.id)))
            """).ToHashSetAsync(token);

    [HttpGet("contacts")]
    public async Task<IActionResult> Contacts(Guid customerId, CancellationToken token,
        [FromQuery, Range(1, 1000000)] int page = 1, [FromQuery] string? from = null, [FromQuery] string? to = null,
        [FromQuery] string? employment = null)
    {
        if (!CustomerRecordRange.TryParse(from, to, out var range)) return BadRequest();
        var query = context.CustomerContacts.ForCustomer(customerId, range, complete: employment == "complete");
        switch (employment)
        {
            case null or "complete": break;
            case "employed": query = query.Where(c => c.IsEmployed == true); break;
            case "notEmployed": query = query.Where(c => c.IsEmployed == false); break;
            case "unknown": query = query.Where(c => c.IsEmployed == null); break;
            default: return BadRequest();
        }
        if (!await context.Customers.AnyAsync(c => c.Id == customerId, token)) return Missing();
        var total = await query.CountAsync(token);
        var contacts = await query.OrderBy(c => c.CreatedAt).ThenBy(c => c.Id)
            .Skip((page - 1) * 30).Take(30).ToArrayAsync(token);
        return Ok(new CustomerContactsModel(contacts.Select(CustomerContactModel.FromContact).ToArray(), total, page));
    }

    [HttpPost("contacts")]
    public Task<IActionResult> AddContact(Guid customerId, CustomerContactInput input, CancellationToken token) =>
        SaveContact(customerId, null, input, token);

    [HttpPut("contacts/{contactId:guid}")]
    public Task<IActionResult> EditContact(Guid customerId, Guid contactId, CustomerContactInput input, CancellationToken token) =>
        SaveContact(customerId, contactId, input, token);

    private async Task<IActionResult> SaveContact(Guid customerId, Guid? contactId, CustomerContactInput input, CancellationToken token)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        // Serialize module writes against concurrent customer deletion.
        if (!await LockCustomer(customerId, token)) return Missing();
        var contact = contactId is null ? new CustomerContact { CustomerId = customerId } :
            await context.CustomerContacts.SingleOrDefaultAsync(c => c.CustomerId == customerId && c.Id == contactId, token);
        if (contact is null) return Missing();
        input.Apply(contact);
        if (contactId is null) context.CustomerContacts.Add(contact);
        await context.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
        return StatusCode(contactId is null ? StatusCodes.Status201Created : StatusCodes.Status200OK, CustomerContactModel.FromContact(contact));
    }

    [HttpDelete("contacts/{contactId:guid}")]
    public async Task<IActionResult> DeleteContact(Guid customerId, Guid contactId, CancellationToken token)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        if (!await LockCustomer(customerId, token)) return Missing();
        try
        {
            var count = await context.CustomerContacts.Where(c => c.CustomerId == customerId && c.Id == contactId).ExecuteDeleteAsync(token);
            await transaction.CommitAsync(token);
            return count == 0 ? Missing() : NoContent();
        }
        catch (PostgresException e) when (e.SqlState is PostgresErrorCodes.ForeignKeyViolation or PostgresErrorCodes.RestrictViolation)
        { return Conflict(new RequestResponse("This contact has associated service tickets.", 409)); }
    }

    private async Task<bool> LockCustomer(Guid id, CancellationToken token) =>
        (await context.Customers.FromSql($"SELECT * FROM \"Customers\" WHERE \"Id\" = {id} FOR UPDATE")
            .AsNoTracking().ToArrayAsync(token)).Length == 1;

    private NotFoundObjectResult Missing() => NotFound(new RequestResponse("The customer or contact no longer exists.", 404));
}
