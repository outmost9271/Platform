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
      tickets.set(id, { link, size })
      return { id, name, size }
    })
    delete row.resources
  }
  return tickets
}

async function original({ link, size }, signal, get) {
  const response = await get(link, {
    method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  })
  if (response.status !== 200 || !response.body || /(?:html|json|xml\s*(?:;|$))/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel()
    throw new Error('response')
  }
  const bytes = Buffer.alloc(size)
  let offset = 0
  for await (const chunk of response.body) {
    if (offset + chunk.length > size) throw new Error('length')
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  if (offset !== size || /^\s*(?:<!doctype\s+html|<html\b|<\?xml\b|\{\s*")/i.test(bytes.toString('utf8', 0, 192))) {
    throw new Error('length')
  }
  return bytes
}

// Each binary frame is the expected ID, a digest and exactly the declared number of bytes.
// Limit network and memory independently of the number of orders and honor socket backpressure.
export async function sendContracts(socket, tickets, ids, get = fetch) {
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => !tickets.has(id))) throw new Error('manifest')
  const abort = new AbortController()
  const stop = () => abort.abort()
  socket.once('close', stop)
  let next = 0
  let sent = 0
  const worker = async () => {
    while (next < ids.length && !abort.signal.aborted) {
      const id = ids[next++]
      const bytes = await original(tickets.get(id), abort.signal, get)
      if (abort.signal.aborted) return
      // Keep each header and payload together even when other workers are ready.
      socket.write(Buffer.concat([Buffer.from(id, 'hex'), digest(bytes)]))
      if (!socket.write(bytes)) await once(socket, 'drain', { signal: abort.signal })
      sent++
      if (sent % 100 === 0 || sent === ids.length) console.log(`已传输 ${sent}/${ids.length} 个合同原件。`)
    }
  }
  try {
    await Promise.all(Array.from({ length: Math.min(3, ids.length) }, worker))
    if (sent !== ids.length) throw new Error('transfer')
  } finally {
    stop()
    socket.off('close', stop)
  }
}
