import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readSalesOrders } from './web.mjs'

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
  const input = `(${readSalesOrders.toString()})(${JSON.stringify(scope)},${JSON.stringify(batch)})` +
    `.catch(error=>({failure:['page','identity','department','revision','incomplete','schema','option','reference','attachment','field','date','amount'].includes(error.message)?error.message:'request'}))`
  const result = browser(['--tab', tab, 'eval', '--stdin'], input).result
  if (!Array.isArray(result)) throw new Error(result?.failure || 'request')
  return result
}
async function collect(socket) {
  const keys = read(null)
  const orders = []
  for (let i = 0; i < keys.length; i += 5) {
    if (socket.destroyed) return
    orders.push(...read(keys.slice(i, i + 5)))
    await new Promise(resolve => setImmediate(resolve))
  }
  if (socket.destroyed) return
  if (JSON.stringify(keys) !== JSON.stringify(read(null)) || orders.length !== keys.length) throw new Error('revision')
  socket.end(JSON.stringify({ scope, total: keys.length, orders }))
  console.log(`已读取并复核 ${orders.length} 笔订单。提交结果请在平台核对。`)
}

// The private directory is shared only with this instance. One connection = one fresh scan.
process.umask(0o077)
let busy = false
const server = createServer(socket => {
  socket.on('error', () => socket.destroy())
  if (busy || !connected) return socket.destroy()
  socket.setTimeout(10000, () => socket.destroy())
  let request = ''
  socket.on('data', data => {
    request += data.toString()
    if (busy || !'orders-v1\n'.startsWith(request)) return socket.destroy()
    if (request !== 'orders-v1\n') return
    socket.setTimeout(0)
    busy = true
    // Avoid minute-long background timer throttling during a long scan. Only our own
    // order tab stays live; release it as soon as the current request ends.
    browser(['--tab', tab, 'tab', 'keep', 'live'])
    collect(socket).catch(error => {
      const reason = /^[a-z]+$/.test(error.message) ? error.message : 'request'
      console.error('未发送订单：', reason)
      socket.end(JSON.stringify({ error: reason }))
      if (!connected) server.close()
    }).finally(() => {
      busy = false
      if (connected) browser(['--tab', tab, 'tab', 'keep', 'throttled'])
    })
  })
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
