using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Features.Contacts;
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
        var contact = await Writes(channelId).Save(contactId, input, token);
        if (contact is null) return Missing();
        return StatusCode(contactId is null ? StatusCodes.Status201Created : StatusCodes.Status200OK,
            ChannelContactModel.FromContact(contact));
    }

    [HttpDelete("{contactId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(Guid channelId, Guid contactId, CancellationToken token) =>
        await Writes(channelId).Delete(contactId, token) ? NoContent() : Missing();

    private DirectoryContactWrites<ChannelContact> Writes(Guid channelId) => new(context,
        $"""SELECT "Id" AS "Value" FROM "Channels" WHERE "Id" = {channelId} FOR UPDATE""",
        context.ChannelContacts.Where(c => c.ChannelId == channelId), () => new ChannelContact { ChannelId = channelId });

    private NotFoundObjectResult Missing() =>
        NotFound(new RequestResponse("The channel or contact no longer exists.", StatusCodes.Status404NotFound));
}
