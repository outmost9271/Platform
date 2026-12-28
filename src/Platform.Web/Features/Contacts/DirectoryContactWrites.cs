using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.Customers.Models;

namespace Platform.Web.Features.Contacts;

// Each directory supplies a lock, a query and a factory scoped to the same route owner.
internal sealed class DirectoryContactWrites<TContact>(AppDbContext context, FormattableString lockOwner,
    IQueryable<TContact> contacts, Func<TContact> create) where TContact : ContactRecord
{
    public async Task<TContact?> Save(Guid? contactId, CustomerContactInput input, CancellationToken token)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        if (!await LockOwner(token)) return null;
        var contact = contactId is null ? create() : await contacts.SingleOrDefaultAsync(c => c.Id == contactId, token);
        if (contact is null) return null;
        input.Apply(contact);
        if (contactId is null) context.Add(contact);
        try { await context.SaveChangesAsync(token); }
        catch (DbUpdateConcurrencyException) { return null; }
        await transaction.CommitAsync(token);
        return contact;
    }

    public async Task<bool> Delete(Guid contactId, CancellationToken token)
    {
        await using var transaction = await context.Database.BeginTransactionAsync(token);
        if (!await LockOwner(token)) return false;
        var count = await contacts.Where(c => c.Id == contactId).ExecuteDeleteAsync(token);
        await transaction.CommitAsync(token);
        return count != 0;
    }

    // Serialize all contact writes with deletion of the parent, including concurrent edits and deletes.
    private async Task<bool> LockOwner(CancellationToken token) =>
        (await context.Database.SqlQuery<Guid>(lockOwner).ToArrayAsync(token)).Length == 1;
}
