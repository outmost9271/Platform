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
const branch = execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
if (!/^\/docker\/Platform-[A-Za-z0-9-]+-test-\d{5}$/.test(dir) || realpathSync(dir) !== dir || branch === 'main'
  || readFileSync(`${dir}/branch`, 'utf8').trim() !== branch || readFileSync(`${dir}/worktree`, 'utf8').trim() !== root
  || Buffer.byteLength(socketPath) >= 108) throw new Error('销售订单连接器只允许本分支绑定的测试站。')
const folder = lstatSync(`${dir}/sales-orders-web`)
const file = lstatSync(`${dir}/fxiaoke.json`)
if (!folder.isDirectory() || (folder.mode & 0o777) !== 0o700 || !file.isFile() || (file.mode & 0o777) !== 0o600) {
  throw new Error('请核实订单通信目录及来源配置权限。')
}
function scopeForInstance() {
  let config
  try { config = JSON.parse(readFileSync(`${dir}/fxiaoke.json`, 'utf8')) }
  catch { throw new Error('无法读取本实例的纷享配置。') }
  const { ea, salesOrderDepartmentId, salesOrderWeb } = config ?? {}
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(ea || '') || !Number.isSafeInteger(salesOrderDepartmentId)
    || salesOrderDepartmentId <= 0 || salesOrderDepartmentId === 999999
    || ![salesOrderWeb?.tenantId, salesOrderWeb?.employeeId].every(x => typeof x === 'string' && /^[1-9]\d{0,18}$/.test(x))) {
    throw new Error('销售订单网页范围未核准。')
  }
  return { tenant: ea, tenantId: salesOrderWeb.tenantId, employeeId: salesOrderWeb.employeeId, departmentId: String(salesOrderDepartmentId) }
}
const scope = scopeForInstance()
const tab = 'salesWeb'
let connected = true
function browser(args, input) {
  let response
  try {
    response = JSON.parse(execFileSync('agent-browser', [...args, '--json'], {
      input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'], maxBuffer: 4 * 1024 * 1024, timeout: 60000,
    }))
    if (!response.success) throw new Error('browser')
  } catch {
    connected = false
    throw new Error('浏览器命令失败，停止本次连接。')
  }
  return response.data
}
function read(batch) {
  const input = `(${readSalesOrders.toString()})(${JSON.stringify(scope)},${JSON.stringify(batch)},true)` +
    `.catch(error=>({failure:['page','identity','department','revision','incomplete','schema','option','reference','attachment','field','date','amount'].includes(error.message)?error.message:'request'}))`
  const result = browser(['--tab', tab, 'eval', '--stdin'], input).result
  if (!Array.isArray(result)) throw new Error(result?.failure || 'request')
  return result
}
function frame(data) {
  const body = Buffer.from(JSON.stringify(data))
  const size = Buffer.alloc(4)
  size.writeUInt32BE(body.length)
  return Buffer.concat([size, body])
}

async function collect(socket, lines, apply) {
  const keys = read(null)
  const orders = []
  for (let i = 0; i < keys.length; i += 12) {
    if (socket.destroyed) return
    orders.push(...read(keys.slice(i, i + 12)))
    if (orders.length % 60 === 0) console.log(`已核对 ${orders.length}/${keys.length} 笔订单详情。`)
    await new Promise(resolve => setImmediate(resolve))
  }
  if (socket.destroyed) return
  const current = () => JSON.stringify(keys) === JSON.stringify(read(null))
  if (!current() || orders.length !== keys.length) throw new Error('revision')
  const tickets = splitContracts(orders, scope.tenantId)
  const manifest = frame({ scope, total: keys.length, orders })
  console.log(`已复核 ${orders.length} 笔订单、${tickets.size} 个合同附件。`)
  if (!apply) return socket.end(manifest)
  socket.write(manifest)
  socket.setTimeout(120000, () => socket.destroy())
  const request = await lines.next()
  socket.setTimeout(0)
  if (request.done || socket.destroyed) return
  const ids = JSON.parse(request.value)
  const progress = await contractProgress(dir, scope, keys, ids)
  await sendContracts(socket, tickets, ids, fetch, progress)
  if (ids.length && !current()) throw new Error('revision')
  socket.end('OK')
  await progress.clear()
  console.log('传输已完成。提交结果请在平台核对。')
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

// The private directory is shared only with this instance. One connection = one fresh scan.
process.umask(0o077)
let busy = false
const server = createServer(async socket => {
  socket.on('error', () => socket.destroy())
  if (busy || !connected) return socket.destroy()
  busy = true
  let live = false
  try {
    socket.setTimeout(10000, () => socket.destroy())
    const lines = commands(socket)
    const { value } = await lines.next()
    if (value !== 'orders-v3:preview' && value !== 'orders-v3:apply') return socket.destroy()
    socket.setTimeout(0)
    browser(['--tab', tab, 'tab', 'keep', 'live'])
    live = true
    await collect(socket, lines, value === 'orders-v3:apply')
  } catch (error) {
    const reason = /^[a-z]{1,20}$/.test(error.message) ? error.message : 'request'
    console.error('订单或合同传输中止：', reason)
    if (!socket.destroyed && !socket.bytesWritten) socket.end(frame({ error: reason }))
    else socket.destroy()
    if (!connected) server.close()
  } finally {
    busy = false
    if (connected && live) browser(['--tab', tab, 'tab', 'keep', 'throttled'])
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
