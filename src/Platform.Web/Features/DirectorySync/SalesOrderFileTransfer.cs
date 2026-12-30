using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Platform.Web.Features.SalesOrders;
using Platform.Web.Infrastructure.Storage;

namespace Platform.Web.Features.DirectorySync;

// All network and storage I/O finishes before the worker opens the business transaction.
// Files are private and content-addressed. Only a committed, active order can make them downloadable.
internal sealed class SalesOrderFileTransfer(AppDbContext db, SyncHistory history, IBlobStorage storage)
{
    internal async Task ReceiveAsync(SalesOrderSnapshot snapshot, Stream channel, CancellationToken ct)
    {
        var selected = snapshot.WebDetails!.Keys.ToArray();
        var previous = selected.Length == 0 ? [] : await db.Set<SalesOrder>().AsNoTracking()
            .Where(x => x.Tenant == snapshot.Tenant && x.ContractFiles != null && selected.Contains(x.SourceId))
            .ToDictionaryAsync(x => x.SourceId, x => x.ContractFiles!, ct);
        var missing = new Dictionary<string, (SalesOrderContract[] Files, int Index)>(StringComparer.Ordinal);
        foreach (var (sourceId, detail) in snapshot.WebDetails!)
        {
            var files = detail.ContractFiles!;
            var saved = previous.TryGetValue(sourceId, out var data)
                ? history.Read<SalesOrderContract[]>(data).ToDictionary(f => f.Id) : [];
            for (var i = 0; i < files.Length; i++)
            {
                var item = files[i];
                if (saved.TryGetValue(item.Id, out var old) && item.Name == old.Name && item.AcceptsLength(old.Size) &&
                    await VerifiedAsync(storage, old, ct)) files[i] = old;
                else missing.Add(item.Id, (files, i));
            }
        }
        await ReceiveMissingAsync(channel, storage, missing, ct);
    }

    internal static async Task ReceiveMissingAsync(Stream channel, IBlobStorage storage,
        Dictionary<string, (SalesOrderContract[] Files, int Index)> missing, CancellationToken ct)
    {
        var written = new List<string>();
        try
        {
            await channel.WriteAsync(JsonSerializer.SerializeToUtf8Bytes(missing.Keys), ct);
            await channel.WriteAsync("\n"u8.ToArray(), ct);
            var header = new byte[68];
            long received = 0;
            while (missing.Count > 0)
            {
                await channel.ReadExactlyAsync(header, ct);
                var id = Convert.ToHexStringLower(header.AsSpan(0, 32));
                if (!missing.Remove(id, out var target)) throw new SyncGuardException("合同附件重复或不属于本批订单。");
                var declared = target.Files[target.Index];
                var length = BinaryPrimitives.ReadInt32BigEndian(header.AsSpan(64));
                if (!declared.AcceptsLength(length) || (received += length) > 2L * 1024 * 1024 * 1024)
                    throw new SyncGuardException("合同原件大小不符或超限。");
                var file = declared with { Size = length, Sha256 = Convert.ToHexStringLower(header.AsSpan(32, 32)) };
                var bytes = new byte[length];
                await channel.ReadExactlyAsync(bytes, ct);
                if (declared.Size != length && (length < 5 || bytes[0] != 255 || bytes[1] != 216 || bytes[2] != 255 || bytes[^2] != 255 || bytes[^1] != 217))
                    throw new SyncGuardException("合同 JPEG 文件不完整。");
                if (!SHA256.HashData(bytes).AsSpan().SequenceEqual(header.AsSpan(32, 32)))
                    throw new SyncGuardException("合同文件传输校验不一致。");
                if (!await VerifiedAsync(storage, file, ct))
                {
                    var path = SalesOrderContract.StorageKey(file.Sha256);
                    if (!await storage.ExistsAsync(path, ct)) written.Add(path);
                    using var input = new MemoryStream(bytes, writable: false);
                    await storage.WriteAsync(path, input, cancellationToken: ct);
                    if (!await VerifiedAsync(storage, file, ct)) throw new SyncGuardException("合同文件存储校验失败。");
                }
                target.Files[target.Index] = file;
            }
            var end = new byte[2];
            await channel.ReadExactlyAsync(end, ct);
            if (!end.AsSpan().SequenceEqual("OK"u8) || await channel.ReadAsync(end, ct) != 0)
                throw new SyncGuardException("合同批次未通过最终订单清单核对。");
        }
        catch
        {
            // The worker serializes imports. Never delete an object that existed before this transfer.
            using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            foreach (var path in written)
            {
                if (cleanup.IsCancellationRequested) break;
                try { await storage.DeleteAsync(path, cleanup.Token); }
                catch (Exception) { /* Preserve the transfer error. No manifest will reference these files. */ }
            }
            throw;
        }
    }

    internal static async Task<bool> VerifiedAsync(IBlobStorage storage, SalesOrderContract file, CancellationToken ct)
    {
        var path = SalesOrderContract.StorageKey(file.Sha256);
        if (!await storage.ExistsAsync(path, ct)) return false;
        var item = await storage.GetBlobAsync(path, ct);
        if (item.IsDirectory || item.Size != file.Size) return false;
        await using var stream = await storage.OpenReadAsync(path, ct);
        var hash = await SHA256.HashDataAsync(stream, ct);
        return Convert.ToHexStringLower(hash) == file.Sha256;
    }
}
