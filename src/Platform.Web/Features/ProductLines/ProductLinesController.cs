using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Platform.Web.Features.ProductLines.Models;
using Platform.Web.Middlewares;

namespace Platform.Web.Features.ProductLines;

[ApiController, Route("api/product-lines"), RequireUser, AutoValidateAntiforgeryToken, ApiAntiforgeryFailure]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class ProductLinesController(AppDbContext context, IAntiforgery antiforgery) : ControllerBase
{
    [HttpGet]
    public async Task<ProductLineListModel> List(CancellationToken token, [FromQuery, Range(1, 1000000)] int page = 1,
        [FromQuery, StringLength(200)] string? search = null)
    {
        var query = context.ProductLines.AsNoTracking();
        if (search?.Trim() is { Length: > 0 } term)
        {
            var pattern = $"%{term.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_")}%";
            query = query.Where(p => EF.Functions.ILike(p.Name, pattern, "\\") || EF.Functions.ILike(p.Description, pattern, "\\"));
        }
        var total = await query.CountAsync(token);
        var items = await query.OrderBy(p => p.Name).ThenBy(p => p.Id)
            .Skip((page - 1) * 30).Take(30).Select(p => new ProductLineModel(p.Id, p.Name, p.Description)).ToArrayAsync(token);
        return new(items, total, page, antiforgery.GetAndStoreTokens(HttpContext).RequestToken!);
    }

    [HttpGet("options")]
    public async Task<ChoiceModel[]> Options(CancellationToken token, [FromQuery, StringLength(200)] string? search = null, Guid? selectedId = null)
    {
        var query = context.ProductLines.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(search)) query = query.Where(p => p.Name.Contains(search.Trim()));
        var items = await query.OrderBy(p => p.Name).ThenBy(p => p.Id).Take(30).Select(p => new ChoiceModel(p.Id, p.Name)).ToListAsync(token);
        if (selectedId is { } id && items.All(p => p.Id != id) && await context.ProductLines.FindAsync([id], token) is { } selected)
            items.Add(new(selected.Id, selected.Name));
        return items.ToArray();
    }

    [HttpPost]
    public Task<IActionResult> Create(ProductLineInput input, CancellationToken token) => Save(null, input, token);
    [HttpPut("{id:guid}")]
    public Task<IActionResult> Edit(Guid id, ProductLineInput input, CancellationToken token) => Save(id, input, token);

    private async Task<IActionResult> Save(Guid? id, ProductLineInput input, CancellationToken token)
    {
        var product = id is null ? new ProductLine() : await context.ProductLines.SingleOrDefaultAsync(p => p.Id == id, token);
        if (product is null) return NotFound();
        product.Name = input.Name.Trim();
        product.Description = input.Description?.Trim() ?? string.Empty;
        if (id is null) context.ProductLines.Add(product);
        try { await context.SaveChangesAsync(token); }
        catch (DbUpdateConcurrencyException) { return NotFound(); }
        catch (DbUpdateException e) when (e.InnerException is PostgresException { SqlState: PostgresErrorCodes.UniqueViolation })
        { return Conflict(new RequestResponse("A product line with this name already exists.", 409)); }
        return StatusCode(id is null ? 201 : 200, new ProductLineModel(product.Id, product.Name, product.Description));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken token)
    {
        try { return await context.ProductLines.Where(p => p.Id == id).ExecuteDeleteAsync(token) == 0 ? NotFound() : NoContent(); }
        catch (PostgresException e) when (e.SqlState is PostgresErrorCodes.ForeignKeyViolation or PostgresErrorCodes.RestrictViolation)
        { return Conflict(new RequestResponse("This product line is referenced by service tickets.", 409)); }
    }
}
