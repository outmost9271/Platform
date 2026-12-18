using System.ComponentModel.DataAnnotations;
using System.Data;
using System.Security.Claims;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.Channels.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Channels;

[ApiController]
[Route("api/channels")]
[RequirePermission(PermissionCatalog.ChannelsAccess)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[AutoValidateAntiforgeryToken]
[ApiAntiforgeryFailure]
public sealed class ChannelsController(AppDbContext context, IAntiforgery antiforgery) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<ChannelListModel>> List(CancellationToken token,
        [FromQuery, Range(1, 1000000)] int page = 1,
        [FromQuery, Range(1, 100)] int pageSize = 30,
        [FromQuery, StringLength(Channel.MaxVendorsLength)] string? search = null,
        [FromQuery, StringLength(32)] string? channelType = null)
    {
        var query = context.Channels.AsNoTracking();
        if (channelType?.Trim() is { } type)
        {
            if (!Channel.IsValidType(type)) return BadRequest();
            query = query.Where(c => c.ChannelType == type);
        }
        if (search?.Trim() is { Length: > 0 } term)
        {
            if (term.Contains('\0')) return BadRequest();
            var pattern = $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
            query = query.Where(c => EF.Functions.ILike(c.FullName, pattern, "\\") ||
                c.MainVendors != null && EF.Functions.ILike(c.MainVendors, pattern, "\\"));
        }

        await using var snapshot = await context.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var total = await query.CountAsync(token);
        var items = await query.OrderByDescending(c => c.CreatedAt).ThenBy(c => c.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(c => ChannelModel.FromChannel(c)).ToArrayAsync(token);
        await snapshot.CommitAsync(token);
        return new ChannelListModel(items, total, antiforgery.GetAndStoreTokens(HttpContext).RequestToken!);
    }

    [HttpGet("options")]
    public Task<ChannelOptionModel[]> Options(CancellationToken token) =>
        context.Channels.OrderBy(c => c.FullName).Select(c => new ChannelOptionModel(c.Id, c.FullName)).ToArrayAsync(token);

    [HttpGet("{id:guid}/follow-ups")]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<ChannelFollowUpsModel>> FollowUps(Guid id, CancellationToken token)
    {
        var channel = await context.Channels.AsNoTracking().Where(c => c.Id == id)
            .Select(c => new
            {
                c.FullName,
                Items = context.ChannelFollowUps.Where(f => f.ChannelId == c.Id)
                    .OrderByDescending(f => f.Date).ThenByDescending(f => f.CreatedAt).ThenByDescending(f => f.Id)
                    .Select(f => ChannelFollowUpModel.FromFollowUp(f)).ToArray()
            }).SingleOrDefaultAsync(token);
        if (channel is null) return ChannelNotFound();
        return new ChannelFollowUpsModel(id, channel.FullName, channel.Items,
            antiforgery.GetAndStoreTokens(HttpContext).RequestToken!);
    }

    [HttpPost("{id:guid}/follow-ups")]
    [ProducesResponseType<ChannelFollowUpModel>(StatusCodes.Status201Created)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> AddFollowUp(Guid id, ChannelFollowUpInput input, CancellationToken token)
    {
        var userId = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var actor = await context.Users.FindAsync([userId], token);
        if (actor is null) return Unauthorized();
        var followUp = new ChannelFollowUp
        {
            ChannelId = id,
            Date = input.Date,
            UserId = actor.Id,
            UserName = string.IsNullOrWhiteSpace(actor.RealName) ? actor.UserName! : actor.RealName,
            Content = input.Content.Trim()
        };
        context.ChannelFollowUps.Add(followUp);
        try
        {
            await context.SaveChangesAsync(token);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.ForeignKeyViolation, ConstraintName: "FK_ChannelFollowUps_Channels_ChannelId" })
        {
            // The FK also covers a deletion racing this insert; there is no check-then-write gap.
            return ChannelNotFound();
        }
        return StatusCode(StatusCodes.Status201Created, ChannelFollowUpModel.FromFollowUp(followUp));
    }

    [HttpPost]
    [ProducesResponseType<ChannelModel>(StatusCodes.Status201Created)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Create(ChannelInput input, CancellationToken token) => Save(null, input, token);

    [HttpPut("{id:guid}")]
    [ProducesResponseType<ChannelModel>(StatusCodes.Status200OK)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Edit(Guid id, ChannelInput input, CancellationToken token) => Save(id, input, token);

    private async Task<IActionResult> Save(Guid? id, ChannelInput input, CancellationToken token)
    {
        var channel = input.ToChannel();
        if (id is Guid channelId)
        {
            // Replace all editable fields atomically, without changing the original list position.
            channel.Id = channelId;
            var entry = context.Entry(channel);
            entry.State = EntityState.Modified;
            entry.Property(c => c.CreatedAt).IsModified = false;
        }
        else context.Channels.Add(channel);

        try
        {
            await context.SaveChangesAsync(token);
        }
        catch (DbUpdateConcurrencyException)
        {
            return ChannelNotFound();
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_Channels_FullName" })
        {
            return Conflict(new RequestResponse("A channel with this full name already exists.", StatusCodes.Status409Conflict));
        }
        return StatusCode(id is null ? StatusCodes.Status201Created : StatusCodes.Status200OK, ChannelModel.FromChannel(channel));
    }

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken token) =>
        await context.Channels.Where(c => c.Id == id).ExecuteDeleteAsync(token) == 0 ? ChannelNotFound() : NoContent();

    private NotFoundObjectResult ChannelNotFound() =>
        NotFound(new RequestResponse("The channel no longer exists.", StatusCodes.Status404NotFound));
}
