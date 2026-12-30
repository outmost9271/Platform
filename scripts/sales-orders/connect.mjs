import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readSalesOrders } from './web.mjs'
import { sendContracts, splitContracts } from './contracts.mjs'
import { contractProgress } from './progress.mjs'

// Run explicitly under agent-browser-workflow run. Never take a URL or a script from the app.
const root = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/, '')
const dir = resolve(process.argv[2] || '.')
const socketPath = `${dir}/sales-orders-web/orders.sock`
function scopeForInstance() {
  const branch = execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  if (!/^\/docker\/Platform-[A-Za-z0-9-]+-test-\d{5}$/.test(dir) || realpathSync(dir) !== dir || branch === 'main'
    || readFileSync(`${dir}/branch`, 'utf8').trim() !== branch || readFileSync(`${dir}/worktree`, 'utf8').trim() !== root
    || Buffer.byteLength(socketPath) >= 108) throw new Error('销售订单连接器只允许本分支绑定的测试站。')
  const folder = lstatSync(`${dir}/sales-orders-web`)
  const file = lstatSync(`${dir}/fxiaoke.json`)
  if (!folder.isDirectory() || (folder.mode & 0o777) !== 0o700 || !file.isFile() || (file.mode & 0o777) !== 0o600) {
    throw new Error('请核实订单通信目录及来源配置权限。')
  }
  let config
  try { config = JSON.parse(readFileSync(`${dir}/fxiaoke.json`, 'utf8')) }
  catch { throw new Error('无法读取本实例的纷享配置。') }
  const { ea, salesOrderDepartmentId, salesOrderWeb } = config ?? {}
  if (typeof ea !== 'string' || !/^[A-Za-z0-9_.-]{1,128}$/.test(ea) || !Number.isSafeInteger(salesOrderDepartmentId)
    || salesOrderDepartmentId <= 0 || salesOrderDepartmentId === 999999
    || ![salesOrderWeb?.tenantId, salesOrderWeb?.employeeId].every(x => typeof x === 'string' && /^[1-9]\d{0,18}$/.test(x))) {
    throw new Error('销售订单网页范围未核准。')
  }
  return { tenant: ea, tenantId: salesOrderWeb.tenantId, employeeId: salesOrderWeb.employeeId, departmentId: String(salesOrderDepartmentId) }
}
const tab = 'salesWeb'
let connected = true
function browser(args, input) {
  let response
  try {
    response = JSON.parse(execFileSync('agent-browser', [...args, '--json'], {
      input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 4 * 1024 * 1024, timeout: 60000,
    }))
    if (!response.success) throw new Error('browser')
  } catch {
    connected = false
    throw new Error('浏览器命令失败，停止本次连接。')
  }
  return response.data
}
const webErrors = ['page', 'identity', 'department', 'revision', 'incomplete', 'schema', 'option', 'reference', 'attachment', 'field', 'date', 'amount']
const safeErrors = new Set([...webErrors, 'manifest', 'size', 'host', 'cache', 'length', 'response', 'jpeg', 'inconsistent', 'transfer'])

export function readScript(scope, batch) {
  // Keep eval bounded: never send the full index or even its digests back to the tab.
  const keys = batch?.map(({ id, ownerId, modified, contractCount }) => ({ id, ownerId, modified, contractCount })) ?? null
  return `(${readSalesOrders.toString()})(${JSON.stringify(scope)},${JSON.stringify(keys)},true)` +
    `.catch(e=>({failure:${JSON.stringify(webErrors)}.includes(e?.message)?e.message:'request'}))`
}
function read(scope, batch) {
  const result = browser(['--tab', tab, 'eval', '--stdin'], readScript(scope, batch)).result
  if (!Array.isArray(result)) throw new Error(result?.failure || 'request')
  return result
}
function frame(data) {
  const body = Buffer.from(JSON.stringify(data))
  const size = Buffer.alloc(4)
  size.writeUInt32BE(body.length)
  return Buffer.concat([size, body])
}

// Match a subsequence of our own strictly ordered List, never a caller-supplied key or URL.
function requestedKeys(keys, ids) {
  if (!Array.isArray(ids) || ids.length > keys.length) throw new Error('manifest')
  let next = 0
  return ids.map(id => {
    if (typeof id !== 'string') throw new Error('manifest')
    while (next < keys.length && keys[next].id !== id) next++
    if (next === keys.length) throw new Error('manifest')
    return keys[next++]
  })
}

async function* commands(socket) {
  let pending = ''
  for await (const part of socket) {
    pending += part.toString('utf8')
    if (pending.length > 4 * 1024 * 1024) throw new Error('request')
    let end
    while ((end = pending.indexOf('\n')) !== -1) {
      const line = pending.slice(0, end)
      pending = pending.slice(end + 1)
      yield line
    }
  }
}

export async function exchange(socket, scope, scan, transfer) {
  const lines = commands(socket)
  const receive = async (timeout = 120000) => {
    socket.setTimeout(timeout)
    const line = await lines.next()
    socket.setTimeout(0)
    if (line.done || socket.destroyed) throw new Error('request')
    return line.value
  }
  let binary = false
  try {
    const command = await receive(10000)
    if (command !== 'orders-v4:preview' && command !== 'orders-v4:apply') throw new Error('request')
    const keys = await scan(null)
    if (!keys.length || keys.length >= 1000) throw new Error('incomplete')
    const original = JSON.stringify(keys)
    const recheck = async () => {
      if (socket.destroyed || JSON.stringify(await scan(null)) !== original) throw new Error('revision')
    }
    if (socket.destroyed) return
    socket.write(frame({ scope, total: keys.length, index: keys }))
    const requested = requestedKeys(keys, JSON.parse(await receive()))
    const orders = []
    for (let i = 0; i < requested.length; i += 12) {
      if (socket.destroyed) return
      const batch = requested.slice(i, i + 12)
      const rows = await scan(batch)
      if (rows.length !== batch.length) throw new Error('revision')
      orders.push(...rows)
      if (orders.length % 60 === 0) console.log(`已核对 ${orders.length}/${requested.length} 笔订单详情。`)
      await new Promise(resolve => setImmediate(resolve))
    }
    if (socket.destroyed) return
    const tickets = splitContracts(orders, scope.tenantId)
    await recheck()
    const manifest = frame({ scope, total: orders.length, orders })
    console.log(`已复核 ${keys.length} 笔索引、${orders.length} 笔订单详情、${tickets.size} 个合同附件。`)
    if (command === 'orders-v4:preview') return socket.end(manifest)
    socket.write(manifest)
    binary = true
    const ids = JSON.parse(await receive())
    // Reject unknown or duplicate IDs before contractProgress can change the resume cache.
    if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => !tickets.has(id))) throw new Error('manifest')
    const progress = await transfer(keys, tickets, ids)
    await recheck()
    socket.end('OK')
    await progress.clear()
    console.log('传输已完成。提交结果请在平台核对。')
  } catch (error) {
    const reason = safeErrors.has(error?.message) ? error.message : 'request'
    console.error('订单或合同传输中止：', reason)
    // Both JSON phases can report an error. Never interleave a JSON frame with file bytes.
    if (!binary && !socket.destroyed && !socket.writableEnded) socket.end(frame({ error: reason }))
    else socket.destroy()
  }
}

// The private directory is shared only with this instance. One connection = one fresh scan.
if (import.meta.main) {
  const scope = scopeForInstance()
  process.umask(0o077)
  let busy = false
  const server = createServer(async socket => {
    socket.on('error', () => socket.destroy())
    socket.on('timeout', () => socket.destroy())
    if (busy || !connected) return socket.destroy()
    busy = true
    let live = false
    try {
      await exchange(socket, scope, batch => {
        if (!live) {
          browser(['--tab', tab, 'tab', 'keep', 'live'])
          live = true
        }
        return read(scope, batch)
      }, async (keys, tickets, ids) => {
        const progress = await contractProgress(dir, scope, keys, ids)
        await sendContracts(socket, tickets, ids, fetch, progress)
        return progress
      })
    } finally {
      busy = false
      if (connected && live) {
        try { browser(['--tab', tab, 'tab', 'keep', 'throttled']) }
        catch { console.error('无法恢复网页节流，停止本次连接。') }
      }
      if (!connected) server.close()
    }
  })
  try {
    browser(['tab', 'new', tab, 'https://www.fxiaoke.com/XV/UI/Home#paasapp/list/=/appId_CRM/SalesOrderObj'])
    await new Promise((done, reject) => {
      server.once('error', reject)
      server.once('close', done)
      server.listen(socketPath, () => console.log('已连接本实例的销售订单入口。请确认网页已登录，再在管理页发起试算或执行。'))
      for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { server.close(); server.unref() })
    })
  } finally {
    if (connected) browser(['tab', 'close', tab])
  }
}
