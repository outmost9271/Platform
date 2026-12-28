using System.ComponentModel.DataAnnotations;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Contacts;
using Platform.Web.Features.Customers.Models;
using Platform.Web.Features.Suppliers.Models;
using Platform.Web.Security;

namespace Platform.Web.Features.Suppliers;

[ApiController]
[Route("api/suppliers/{supplierId:guid}/contacts")]
[RequirePermission(PermissionCatalog.SuppliersAccess)]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
[AutoValidateAntiforgeryToken]
[ApiAntiforgeryFailure]
public sealed class SupplierContactsController(AppDbContext context, IAntiforgery antiforgery) : ControllerBase
{
    private const int PageSize = 30;

    [HttpGet]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<SupplierContactsModel>> List(Guid supplierId, CancellationToken token,
        [FromQuery, Range(1, 1000000)] int page = 1)
    {
        var supplier = await context.Suppliers.AsNoTracking().AsSingleQuery().Where(s => s.Id == supplierId)
            .Select(s => new
            {
                Total = context.SupplierContacts.Count(contact => contact.SupplierId == s.Id),
                Items = context.SupplierContacts.Where(contact => contact.SupplierId == s.Id)
                    .OrderBy(contact => contact.CreatedAt).ThenBy(contact => contact.Id)
                    .Skip((page - 1) * PageSize).Take(PageSize)
                    .Select(contact => SupplierContactModel.FromContact(contact)).ToArray()
            }).SingleOrDefaultAsync(token);
        if (supplier is null) return Missing();
        return new SupplierContactsModel(supplier.Items, supplier.Total, page,
            antiforgery.GetAndStoreTokens(HttpContext).RequestToken!);
    }

    [HttpPost]
    [ProducesResponseType<SupplierContactModel>(StatusCodes.Status201Created)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Create(Guid supplierId, CustomerContactInput input, CancellationToken token) =>
        Save(supplierId, null, input, token);

    [HttpPut("{contactId:guid}")]
    [ProducesResponseType<SupplierContactModel>(StatusCodes.Status200OK)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public Task<IActionResult> Edit(Guid supplierId, Guid contactId, CustomerContactInput input, CancellationToken token) =>
        Save(supplierId, contactId, input, token);

    private async Task<IActionResult> Save(Guid supplierId, Guid? contactId, CustomerContactInput input, CancellationToken token)
    {
        var contact = await Writes(supplierId).Save(contactId, input, token);
        if (contact is null) return Missing();
        return StatusCode(contactId is null ? StatusCodes.Status201Created : StatusCodes.Status200OK,
            SupplierContactModel.FromContact(contact));
    }

    [HttpDelete("{contactId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<RequestResponse>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(Guid supplierId, Guid contactId, CancellationToken token) =>
        await Writes(supplierId).Delete(contactId, token) ? NoContent() : Missing();

    private DirectoryContactWrites<SupplierContact> Writes(Guid supplierId) => new(context,
        $"""SELECT "Id" AS "Value" FROM "Suppliers" WHERE "Id" = {supplierId} FOR UPDATE""",
        context.SupplierContacts.Where(c => c.SupplierId == supplierId), () => new SupplierContact { SupplierId = supplierId });

    private NotFoundObjectResult Missing() =>
        NotFound(new RequestResponse("The supplier or contact no longer exists.", StatusCodes.Status404NotFound));
}
