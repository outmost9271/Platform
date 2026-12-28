using System.ComponentModel.DataAnnotations;
using System.Data;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.Suppliers.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Suppliers;

[ApiController]
[Route("api/suppliers")]
[RequirePermission(PermissionCatalog.SuppliersAccess)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[AutoValidateAntiforgeryToken]
[ApiAntiforgeryFailure]
public sealed class SuppliersController(AppDbContext context, IAntiforgery antiforgery) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<SupplierListModel>> List(CancellationToken token,
        [FromQuery, Range(1, 1000000)] int page = 1,
        [FromQuery, Range(1, 100)] int pageSize = 30,
        [FromQuery, StringLength(Supplier.MaxScopeLength)] string? search = null)
    {
        var query = context.Suppliers.AsNoTracking();
        if (search?.Trim() is { Length: > 0 } term)
        {
            if (term.Contains('\0')) return BadRequest();
            var pattern = $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
            query = query.Where(s => EF.Functions.ILike(s.FullName, pattern, "\\") ||
                s.SupplyScope != null && EF.Functions.ILike(s.SupplyScope, pattern, "\\"));
        }

        await using var snapshot = await context.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, token);
        var total = await query.CountAsync(token);
        var items = await query.OrderByDescending(s => s.CreatedAt).ThenBy(s => s.Id)
            .Skip((page - 1) * pageSize).Take(pageSize)
            .Select(s => SupplierModel.FromSupplier(s)).ToArrayAsync(token);
        await snapshot.CommitAsync(token);
        return new SupplierListModel(items, total, antiforgery.GetAndStoreTokens(HttpContext).RequestToken!);
    }

    [HttpPost]
    [ProducesResponseType<SupplierModel>(StatusCodes.Status201Created)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Create(SupplierInput input, CancellationToken token) => Save(null, input, token);

    [HttpPut("{id:guid}")]
    [ProducesResponseType<SupplierModel>(StatusCodes.Status200OK)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status409Conflict)]
    public Task<IActionResult> Edit(Guid id, SupplierInput input, CancellationToken token) => Save(id, input, token);

    private async Task<IActionResult> Save(Guid? id, SupplierInput input, CancellationToken token)
    {
        var supplier = input.ToSupplier();
        if (id is Guid supplierId)
        {
            supplier.Id = supplierId;
            var entry = context.Entry(supplier);
            entry.State = EntityState.Modified;
            entry.Property(s => s.CreatedAt).IsModified = false;
        }
        else context.Suppliers.Add(supplier);

        try { await context.SaveChangesAsync(token); }
        catch (DbUpdateConcurrencyException) { return Missing(); }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
               { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "IX_Suppliers_FullName" })
        {
            return Conflict(new RequestResponse("A supplier with this full name already exists.", StatusCodes.Status409Conflict));
        }
        return StatusCode(id is null ? StatusCodes.Status201Created : StatusCodes.Status200OK, SupplierModel.FromSupplier(supplier));
    }

    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(Guid id, CancellationToken token) =>
        await context.Suppliers.Where(s => s.Id == id).ExecuteDeleteAsync(token) == 0 ? Missing() : NoContent();

    private NotFoundObjectResult Missing() =>
        NotFound(new RequestResponse("The supplier no longer exists.", StatusCodes.Status404NotFound));
}
