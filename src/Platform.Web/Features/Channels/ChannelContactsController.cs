using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Channels;

[ApiController]
[Route("api/channels/{channelId:guid}/contacts")]
[RequirePermission(PermissionCatalog.ChannelsAccess)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[AutoValidateAntiforgeryToken]
[ApiAntiforgeryFailure]
public sealed class ChannelContactsController(AppDbContext context, IAntiforgery antiforgery) : ControllerBase
{
    private const int PageSize = 30;

    [HttpGet]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ChannelContactsModel>> List(Guid channelId, CancellationToken token,
        [FromQuery, Range(1, 1000000)] int page = 1)
    {
        var channel = await context.Channels.AsNoTracking().AsSingleQuery().Where(c => c.Id == channelId)
            .Select(c => new
            {
                Total = context.ChannelContacts.Count(contact => contact.ChannelId == c.Id),
                Items = context.ChannelContacts.Where(contact => contact.ChannelId == c.Id)
                    .OrderBy(contact => contact.CreatedAt).ThenBy(contact => contact.Id)
                    .Skip((page - 1) * PageSize).Take(PageSize)
                    .Select(contact => ChannelContactModel.FromContact(contact)).ToArray()
            }).SingleOrDefaultAsync(token);
        if (channel is null) return Missing();
        return new ChannelContactsModel(channel.Items, channel.Total, page,
            antiforgery.GetAndStoreTokens(HttpContext).RequestToken!);
    }

    [HttpPost]
    [ProducesResponseType<ChannelContactModel>(StatusCodes.Status201Created)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Create(Guid channelId, CustomerContactInput input, CancellationToken token) =>
        Save(channelId, null, input, token);

    [HttpPut("{contactId:guid}")]
    [ProducesResponseType<ChannelContactModel>(StatusCodes.Status200OK)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Edit(Guid channelId, Guid contactId, CustomerContactInput input, CancellationToken token) =>
        Save(channelId, contactId, input, token);

    private async Task<IActionResult> Save(Guid channelId, Guid? contactId, CustomerContactInput input, CancellationToken token)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        if (!await LockChannel(channelId, token)) return Missing();
        var contact = contactId is null ? new ChannelContact { ChannelId = channelId } :
            await context.ChannelContacts.SingleOrDefaultAsync(c => c.ChannelId == channelId && c.Id == contactId, token);
        if (contact is null) return Missing();
        input.Apply(contact);
        if (contactId is null) context.ChannelContacts.Add(contact);
        try { await context.SaveChangesAsync(token); }
        catch (DbUpdateConcurrencyException) { return Missing(); }
        await transaction.CommitAsync(token);
        return StatusCode(contactId is null ? StatusCodes.Status201Created : StatusCodes.Status200OK,
            ChannelContactModel.FromContact(contact));
    }

    [HttpDelete("{contactId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(Guid channelId, Guid contactId, CancellationToken token)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        if (!await LockChannel(channelId, token)) return Missing();
        var count = await context.ChannelContacts.Where(c => c.ChannelId == channelId && c.Id == contactId)
            .ExecuteDeleteAsync(token);
        await transaction.CommitAsync(token);
        return count == 0 ? Missing() : NoContent();
    }

    // All contact writes lock the same parent first, including edits racing a contact or channel deletion.
    private async Task<bool> LockChannel(Guid channelId, CancellationToken token) =>
        (await context.Database.SqlQuery<Guid>($"""
            SELECT "Id" AS "Value" FROM "Channels" WHERE "Id" = {channelId} FOR UPDATE
            """).ToArrayAsync(token)).Length == 1;

    private NotFoundObjectResult Missing() =>
        NotFound(new RequestResponse("The channel or contact no longer exists.", StatusCodes.Status404NotFound));
}
