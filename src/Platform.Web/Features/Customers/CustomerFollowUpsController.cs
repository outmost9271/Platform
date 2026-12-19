using System.Data;
using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Customers;

[ApiController]
[Route("api/customers/{customerId:guid}")]
[RequireUser]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[AutoValidateAntiforgeryToken]
[ApiAntiforgeryFailure]
public sealed class CustomerFollowUpsController(AppDbContext context) : ControllerBase
{
    private Guid ActorId => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    [HttpGet("follow-ups")]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CustomerFollowUpsModel>> FollowUps(Guid customerId, CancellationToken token,
        [FromQuery] int page = 1, [FromQuery] string? from = null, [FromQuery] string? to = null)
    {
        const int pageSize = CustomersController.PageSize;
        if (!CustomerRecordRange.TryParse(from, to, out var range)) return BadRequest();
        var query = context.CustomerFollowUps.AsNoTracking().InRange(range);
        await using var snapshot = await context.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var count = await context.Customers.Where(c => c.Id == customerId)
            .Select(c => (int?)query.Count(f => f.CustomerId == c.Id)).SingleOrDefaultAsync(token);
        if (count is not int total) return CustomerNotFound();

        var (_, canReadChannels) = await context.GetCustomerReadAccess(ActorId, token);
        var lastPage = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize));
        page = Math.Clamp(page, 1, lastPage);
        var items = await query.Where(f => f.CustomerId == customerId).NewestFirst()
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(f => CustomerFollowUpModel.FromFollowUp(f, canReadChannels)).ToArrayAsync(token);
        await snapshot.CommitAsync(token);
        return new CustomerFollowUpsModel(items, total, page);
    }

    [HttpGet("follow-up-contacts")]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CustomerFollowUpOptionsModel>> Contacts(Guid customerId, CancellationToken token)
    {
        await using var snapshot = await context.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        if (!await context.Customers.AnyAsync(c => c.Id == customerId, token)) return CustomerNotFound();
        var (_, canReadChannels) = await context.GetCustomerReadAccess(ActorId, token);
        var contacts = await context.CustomerContacts.Where(c => c.CustomerId == customerId)
            .OrderBy(c => c.CreatedAt).ThenBy(c => c.Id)
            .Select(c => new CustomerFollowUpContactModel(c.Id, c.Name, c.Position)).ToArrayAsync(token);
        // Keep channels with no contacts visible, without loading the directory or exposing phone numbers.
        var channels = canReadChannels ? await context.CustomerChannels.Where(link => link.CustomerId == customerId)
            .OrderBy(link => link.Channel.FullName)
            .Select(link => new CustomerFollowUpChannelOption(link.ChannelId, link.Channel.FullName,
                context.ChannelContacts.Where(c => c.ChannelId == link.ChannelId)
                    .OrderBy(c => c.CreatedAt).ThenBy(c => c.Id)
                    .Select(c => new CustomerFollowUpContactModel(c.Id, c.Name, c.Position)).ToArray()))
            .ToArrayAsync(token) : null;
        await snapshot.CommitAsync(token);
        return new CustomerFollowUpOptionsModel(customerId, contacts, channels);
    }

    [HttpPost("follow-ups")]
    [ProducesResponseType<CustomerFollowUpModel>(StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> AddFollowUp(Guid customerId, CustomerFollowUpInput input, CancellationToken token)
    {
        var actor = await context.Users.FindAsync([ActorId], token);
        if (actor is null) return Unauthorized();

        await using var transaction = await context.Database.BeginTransactionAsync(token);
        // Contact edits and link replacements take FOR UPDATE. Concurrent appends can share this lock.
        if (!await context.Customers.FromSql($"SELECT * FROM \"Customers\" WHERE \"Id\" = {customerId} FOR KEY SHARE")
            .AnyAsync(token)) return CustomerNotFound();

        var (_, canReadChannels) = await context.GetCustomerReadAccess(actor.Id, token);
        if (!canReadChannels && input.Channels is { Length: > 0 }) return Forbid();

        var contactIds = input.ContactIds ?? [];
        var contacts = await ContactNames(customerId, contactIds, token);
        if (contacts is null) return BadRequest(new RequestResponse("Select contacts belonging to this customer."));

        var pairs = (input.Channels ?? []).SelectMany(c => c.ContactIds,
            (channel, contactId) => (channel.ChannelId, ContactId: contactId)).ToArray();
        var channelIds = pairs.Select(pair => pair.ChannelId).ToArray();
        var channelContactIds = pairs.Select(pair => pair.ContactId).ToArray();
        var channels = await ChannelNames(customerId, channelIds, channelContactIds, token);
        if (channels is null) return BadRequest(new RequestResponse("Select valid contacts belonging to each linked channel."));

        var followUp = new CustomerFollowUp
        {
            CustomerId = customerId,
            Date = input.Date,
            FollowUpType = input.FollowUpType,
            ContactIds = contactIds,
            ContactNames = contacts,
            ChannelIds = channelIds,
            ChannelNames = [.. channels.Select(c => c.FullName)],
            ChannelContactIds = channelContactIds,
            ChannelContactNames = [.. channels.Select(c => c.ContactName)],
            Content = input.Content.Trim(),
            NextPlan = string.IsNullOrWhiteSpace(input.NextPlan) ? null : input.NextPlan.Trim(),
            AuthorId = actor.Id,
            AuthorName = string.IsNullOrWhiteSpace(actor.RealName) ? actor.UserName! : actor.RealName
        };
        context.CustomerFollowUps.Add(followUp);
        await context.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
        return StatusCode(StatusCodes.Status201Created, CustomerFollowUpModel.FromFollowUp(followUp, canReadChannels));
    }

    private async Task<string[]?> ContactNames(Guid customerId, Guid[] ids, CancellationToken token)
    {
        if (ids.Length == 0) return [];
        var names = await context.CustomerContacts.FromSql($"""
            SELECT * FROM "CustomerContacts" WHERE "CustomerId" = {customerId} AND "Id" = ANY({ids}) FOR SHARE
            """).Select(c => new { c.Id, c.Name }).ToDictionaryAsync(c => c.Id, c => c.Name, token);
        if (names.Count != ids.Length || names.Values.Any(string.IsNullOrWhiteSpace)) return null;
        return [.. ids.Select(id => names[id])];
    }

    private sealed record ChannelSnapshot(string FullName, string ContactName);

    private async Task<ChannelSnapshot[]?> ChannelNames(Guid customerId, Guid[] channelIds, Guid[] contactIds,
        CancellationToken token)
    {
        if (channelIds.Length == 0) return [];
        // Join pairs, not two independent sets: swapping contacts between two linked channels must fail.
        var rows = await context.Database.SqlQuery<ChannelSnapshot>($"""
            SELECT c."FullName", person."Name" AS "ContactName"
            FROM unnest({channelIds}, {contactIds}) WITH ORDINALITY AS pair(channel_id, contact_id, ord)
            JOIN "CustomerChannels" link ON link."CustomerId" = {customerId} AND link."ChannelId" = pair.channel_id
            JOIN "Channels" c ON c."Id" = pair.channel_id
            JOIN "ChannelContacts" person ON person."ChannelId" = c."Id" AND person."Id" = pair.contact_id
            ORDER BY pair.ord FOR SHARE OF c, person
            """).ToArrayAsync(token);
        return rows.Length == channelIds.Length ? rows : null;
    }

    private NotFoundObjectResult CustomerNotFound() =>
        NotFound(new RequestResponse("The customer no longer exists.", StatusCodes.Status404NotFound));
}
