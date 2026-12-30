import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile, rmdir } from 'node:fs/promises'

// An interrupted transfer may be resumed only by the same test instance, web identity,
// department, order revisions and set of requested file IDs. Never cache download URLs.
export async function contractProgress(dir, scope, keys, ids) {
  const root = `${dir}/deployments/order-transfer`
  const batch = createHash('sha256').update(JSON.stringify([scope, keys, ids])).digest('hex')
  const expiresBefore = Date.now() - 6 * 3600000
  await mkdir(root, { mode: 0o700, recursive: true })
  const folder = await lstat(root)
  if (!folder.isDirectory() || (folder.mode & 0o777) !== 0o700) throw new Error('cache')
  const clean = async all => {
    for (const name of await readdir(root)) {
      if (!/^[a-f0-9]{64}\.[a-f0-9]{64}(?:\.part)?$/.test(name)) throw new Error('cache')
      const path = `${root}/${name}`
      if (all || !name.startsWith(batch + '.') || name.endsWith('.part') || (await lstat(path)).mtimeMs < expiresBefore) {
        await unlink(path)
      }
    }
  }
  await clean(false)
  const pathFor = id => {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('cache')
    return `${root}/${batch}.${id}`
  }
  let reused = 0
  return {
    async load(id, ticket) {
      const path = pathFor(id)
      try {
        const info = await lstat(path)
        if (!info.isFile() || (info.mode & 0o777) !== 0o600 || info.size > 64 * 1024 * 1024 + 32) throw new Error('cache')
        const file = await readFile(path)
        const body = file.subarray(32)
        if (body.length && (ticket.jpeg || body.length === ticket.size) &&
          createHash('sha256').update(body).digest().equals(file.subarray(0, 32))) {
          reused++
          return body
        }
        await unlink(path)
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
      return null
    },
    async save(id, bytes, hash) {
      const path = pathFor(id)
      await writeFile(path + '.part', [hash, bytes], { flag: 'wx', mode: 0o600 })
      await rename(path + '.part', path)
    },
    async clear() {
      if (reused) console.log(`已复核并复用 ${reused} 个本批合同文件。`)
      await clean(true)
      await rmdir(root)
    },
  }
}
