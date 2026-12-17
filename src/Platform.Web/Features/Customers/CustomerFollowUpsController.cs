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

        var lastPage = Math.Max(1, (int)Math.Ceiling(total / (double)pageSize));
        page = Math.Clamp(page, 1, lastPage);
        var items = await query.Where(f => f.CustomerId == customerId).NewestFirst()
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(f => CustomerFollowUpModel.FromFollowUp(f)).ToArrayAsync(token);
        await snapshot.CommitAsync(token);
        return new CustomerFollowUpsModel(items, total, page);
    }

    [HttpGet("follow-up-contacts")]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<CustomerFollowUpContactModel[]>> Contacts(Guid customerId, CancellationToken token)
    {
        var customer = await context.Customers.AsNoTracking().AsSingleQuery().Where(c => c.Id == customerId)
            .Select(c => new
            {
                Contacts = context.CustomerContacts.Where(contact => contact.CustomerId == c.Id)
                    .OrderBy(contact => contact.CreatedAt).ThenBy(contact => contact.Id)
                    .Select(contact => new CustomerFollowUpContactModel(contact.Id, contact.Name, contact.Position)).ToArray()
            }).SingleOrDefaultAsync(token);
        if (customer is null) return CustomerNotFound();
        return customer.Contacts;
    }

    [HttpPost("follow-ups")]
    [ProducesResponseType<CustomerFollowUpModel>(StatusCodes.Status201Created)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> AddFollowUp(Guid customerId, CustomerFollowUpInput input, CancellationToken token)
    {
        var userId = Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var actor = await context.Users.FindAsync([userId], token);
        if (actor is null) return Unauthorized();

        await using var transaction = await context.Database.BeginTransactionAsync(token);
        // Contact writes take FOR UPDATE on the customer. Concurrent appends can share this lock.
        if (!await context.Customers.FromSql($"SELECT * FROM \"Customers\" WHERE \"Id\" = {customerId} FOR KEY SHARE")
            .AnyAsync(token)) return CustomerNotFound();

        string? contactName = null;
        if (input.ContactId is Guid contactId)
        {
            contactName = await context.CustomerContacts.FromSql($"""
                SELECT * FROM "CustomerContacts" WHERE "CustomerId" = {customerId} AND "Id" = {contactId} FOR SHARE
                """).Select(c => c.Name).SingleOrDefaultAsync(token);
            if (string.IsNullOrWhiteSpace(contactName))
                return BadRequest(new RequestResponse("Select a valid contact for this customer.", StatusCodes.Status400BadRequest));
        }

        var followUp = new CustomerFollowUp
        {
            CustomerId = customerId,
            Date = input.Date,
            ContactId = input.ContactId,
            ContactName = contactName,
            Method = input.Method,
            Content = input.Content.Trim(),
            NextPlan = string.IsNullOrWhiteSpace(input.NextPlan) ? null : input.NextPlan.Trim(),
            AuthorId = actor.Id,
            AuthorName = string.IsNullOrWhiteSpace(actor.RealName) ? actor.UserName! : actor.RealName
        };
        context.CustomerFollowUps.Add(followUp);
        await context.SaveChangesAsync(token);
        await transaction.CommitAsync(token);
        return StatusCode(StatusCodes.Status201Created, CustomerFollowUpModel.FromFollowUp(followUp));
    }

    private NotFoundObjectResult CustomerNotFound() =>
        NotFound(new RequestResponse("The customer no longer exists.", StatusCodes.Status404NotFound));
}
