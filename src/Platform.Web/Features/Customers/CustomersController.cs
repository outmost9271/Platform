using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Customers;

[ApiController]
[Route("api/customers")]
[RequireUser]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[AutoValidateAntiforgeryToken]
[ApiAntiforgeryFailure]
public sealed class CustomersController(AppDbContext context, IAntiforgery antiforgery) : ControllerBase
{
    public const int PageSize = 30;

    [HttpGet]
    public async Task<ActionResult<CustomerListModel>> List(CancellationToken token,
        [FromQuery, Range(1, 1000000)] int page = 1,
        [FromQuery, StringLength(Customer.MaxNameLength)] string? search = null,
        [FromQuery, StringLength(32)] string? status = null)
    {
        var query = context.Customers.AsNoTracking();
        if (status is not null)
        {
            if (!Customer.RegistrationStatuses.Contains(status)) return BadRequest();
            query = query.Where(c => c.RegistrationStatus == status);
        }
        if (search?.Trim() is { Length: > 0 } term)
        {
            var pattern = $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
            query = query.Where(c => EF.Functions.ILike(c.FullName, pattern, "\\") ||
                c.Alias != null && EF.Functions.ILike(c.Alias.Name, pattern, "\\"));
        }
        var total = await query.CountAsync(token);
        var items = await query.OrderByDescending(c => c.CreatedAt).ThenBy(c => c.Id)
            .Skip((page - 1) * PageSize).Take(PageSize)
            .Select(c => new CustomerListItem(c.Id, c.FullName, c.Alias == null ? null : c.Alias.Name,
                c.RegistrationStatus, context.CustomerContacts.Count(contact => contact.CustomerId == c.Id)))
            .ToArrayAsync(token);
        return new CustomerListModel(items, total, page,
            antiforgery.GetAndStoreTokens(HttpContext).RequestToken!);
    }

    [HttpPut("{id:guid}")]
    [ProducesResponseType<CustomerModel>(StatusCodes.Status200OK)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Edit(Guid id, CreateCustomerModel model, CancellationToken token)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        await context.Customers.FromSql($"SELECT * FROM \"Customers\" WHERE \"Id\" = {id} FOR UPDATE")
            .AsNoTracking().ToArrayAsync(token);
        var customer = await context.Customers.Include(c => c.Alias).SingleOrDefaultAsync(c => c.Id == id, token);
        if (customer is null) return CustomerNotFound();
        customer.SetCompanyInfo(model.CreditCode, model.Industry, model.Address, model.Notes);
        customer.FullName = model.FullName.Trim();
        customer.ShortName = string.IsNullOrWhiteSpace(model.ShortName) ? null : model.ShortName.Trim();
        customer.RegistrationStatus = model.RegistrationStatus;
        try
        {
            await context.SaveChangesAsync(token);
        }
        catch (DbUpdateConcurrencyException)
        {
            return CustomerNotFound();
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_Customers_FullName" })
        {
            return Conflict(new RequestResponse("A customer with this full name already exists.", StatusCodes.Status409Conflict));
        }
        await transaction.CommitAsync(token);
        return Ok(CustomerModel.FromCustomer(customer));
    }

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken token)
    {
        try { return await context.Customers.Where(c => c.Id == id).ExecuteDeleteAsync(token) == 0 ? CustomerNotFound() : NoContent(); }
        catch (PostgresException e) when (e.SqlState is PostgresErrorCodes.ForeignKeyViolation or PostgresErrorCodes.RestrictViolation)
        { return Conflict(new RequestResponse("This customer is referenced by other records.", 409)); }
    }

    private NotFoundObjectResult CustomerNotFound() =>
        NotFound(new RequestResponse("The customer no longer exists.", StatusCodes.Status404NotFound));

    [HttpPost]
    [ProducesResponseType<CustomerModel>(StatusCodes.Status201Created)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Create(CreateCustomerModel model, CancellationToken token)
    {
        var customer = new Customer
        {
            FullName = model.FullName.Trim(),
            ShortName = string.IsNullOrWhiteSpace(model.ShortName) ? null : model.ShortName.Trim(),
            RegistrationStatus = model.RegistrationStatus
        };
        customer.SetCompanyInfo(model.CreditCode, model.Industry, model.Address, model.Notes);
        context.Customers.Add(customer);
        try
        {
            await context.SaveChangesAsync(token);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_Customers_FullName" })
        {
            return Conflict(new RequestResponse("A customer with this full name already exists.", StatusCodes.Status409Conflict));
        }
        return StatusCode(StatusCodes.Status201Created, CustomerModel.FromCustomer(customer));
    }
}
