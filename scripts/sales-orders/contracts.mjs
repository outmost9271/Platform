import { createHash } from 'node:crypto'
import { once } from 'node:events'

const maxFile = 64 * 1024 * 1024
const digest = bytes => createHash('sha256').update(bytes).digest()

// The server can request only entries in this batch. Neither source paths nor expiring
// download tickets may be serialized in the manifest, diagnostics or the database.
export function splitContracts(orders, tenantId) {
  const tickets = new Map()
  let total = 0
  for (const row of orders) {
    if (!Array.isArray(row.resources)) throw new Error('attachment')
    row.contractFiles = row.resources.map(({ name, size, source, url }, index) => {
      if (!Number.isSafeInteger(size) || size <= 0 || size > maxFile || !source || typeof source !== 'string'
        || !name || name.length > 512 || /^[. ]+$|[:/\\\p{Cc}\p{Bidi_Control}]/u.test(name)) throw new Error('attachment')
      total += size
      if (total > 2 * 1024 ** 3) throw new Error('size')
      const link = URL.parse(url)
      if (!link || link.origin !== 'https://img.fxiaoke.com' || link.username || link.password || link.hash
        || !/^\/FilesOne\/(?:Anonymity\/Sign|Sign\/AuthXC)\/[^/]*$/.test(link.pathname)
        || !link.searchParams.get('Sig') || !link.searchParams.get('Fid')) throw new Error('host')
      const id = digest(JSON.stringify([tenantId, row.id, index, source, name, size])).toString('hex')
      if (tickets.has(id)) throw new Error('attachment')
      const jpeg = /\.jpe?g$/i.test(name)
      if (jpeg && !link.searchParams.has('acModel')) link.href += '&acModel=attachment'
      tickets.set(id, { link, size, jpeg })
      return { id, name, size }
    })
    delete row.resources
  }
  return tickets
}

async function original({ link, size, jpeg }, signal, get) {
  const response = await get(link, {
    method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  })
  if (response.status !== 200 || !response.body || /(?:html|json|xml\s*(?:;|$))/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel()
    throw new Error('response')
  }
  const chunks = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.length
    if (length > (jpeg ? maxFile : size)) throw new Error('length')
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks, length)
  if (jpeg) {
    // The web download can differ from the uploaded JPEG. Accept only the full attachment
    // response, never a preview; the caller checks two independent reads on size changes.
    if (!/^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type') ?? '') ||
      !/^attachment(?:;|$)/i.test(response.headers.get('content-disposition') ?? '') ||
      length < 5 || bytes.readUIntBE(0, 3) !== 0xffd8ff || bytes.readUInt16BE(length - 2) !== 0xffd9) throw new Error('jpeg')
  } else if (length !== size || /^\s*(?:<!doctype\s+html|<html\b|<\?xml\b|\{\s*")/i.test(bytes.toString('utf8', 0, 192))) {
    throw new Error('length')
  }
  return bytes
}

// Each frame carries the expected ID, digest, actual byte length (big endian) and body.
// Limit network and memory independently of the number of orders and honor socket backpressure.
export async function sendContracts(socket, tickets, ids, get = fetch, progress = null) {
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => !tickets.has(id))) throw new Error('manifest')
  const abort = new AbortController()
  const stop = () => abort.abort()
  socket.once('close', stop)
  let next = 0
  let sent = 0
  let corrected = 0
  const worker = async () => {
    while (next < ids.length && !abort.signal.aborted) {
      const id = ids[next++]
      const ticket = tickets.get(id)
      const cached = await progress?.load(id, ticket)
      const bytes = cached ?? await original(ticket, abort.signal, get)
      if (!cached && ticket.jpeg && bytes.length !== ticket.size) {
        const repeat = await original(ticket, abort.signal, get)
        if (!bytes.equals(repeat)) throw new Error('inconsistent')
        corrected++
      }
      if (abort.signal.aborted) return
      // Keep each header and payload together even when other workers are ready.
      const hash = digest(bytes)
      if (progress && !cached) await progress.save(id, bytes, hash)
      if (abort.signal.aborted) return
      const length = Buffer.alloc(4)
      length.writeUInt32BE(bytes.length)
      socket.write(Buffer.concat([Buffer.from(id, 'hex'), hash, length]))
      if (!socket.write(bytes)) await once(socket, 'drain', { signal: abort.signal })
      sent++
      if (sent % 100 === 0 || sent === ids.length) console.log(`已传输 ${sent}/${ids.length} 个合同原件。`)
    }
  }
  try {
    // Bound memory for batches with very large files. Six simultaneous network reads
    // share a single framed channel; the application commits only a complete batch.
    const width = ids.some(id => tickets.get(id).size > 32 * 1024 * 1024) ? 3 : 6
    const tasks = Array.from({ length: Math.min(width, ids.length) }, worker)
    try { await Promise.all(tasks) } catch (error) {
      stop()
      await Promise.allSettled(tasks)
      throw error
    }
    if (sent !== ids.length) throw new Error('transfer')
    if (corrected) console.log(`已双读核对 ${corrected} 个与来源标注大小不同的 JPEG 下载文件。`)
  } finally {
    stop()
    socket.off('close', stop)
  }
}
