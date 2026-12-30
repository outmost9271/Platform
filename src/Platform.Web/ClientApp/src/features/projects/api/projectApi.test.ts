import axios from 'axios'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createConflictReload, writeProjects } from './projectApi'
import { readAnalysis } from './analysisApi'

const settings = { version: 4, routes: [], assignments: [], defaultRouteId: null }

describe('报价单写入', () => {
  afterEach(() => vi.restoreAllMocks())

  it('删除单据通过请求体传递项目版本，保留防伪请求头和更新后的项目', async () => {
    const data = { id: 'p', version: 5, content: { quotes: [] } }
    const remove = vi.spyOn(axios, 'delete').mockResolvedValue({ data })
    expect(await writeProjects('/p/quotes/q', { version: 4 }, 'test-token', 'delete')).toBe(data)
    expect(remove).toHaveBeenCalledExactlyOnceWith('/api/sales-projects/p/quotes/q', {
      data: { version: 4 }, headers: { 'X-CSRF-TOKEN': 'test-token' },
    })
  })
})

describe('冲突后的显式重载', () => {
  afterEach(() => vi.restoreAllMocks())

  it('项目分析冲突不接纳其他项目或旧版本，完结时即使分析版本未变也可重载只读结果', async () => {
    const read = vi.spyOn(axios, 'get')
    const saved = { projectId: 'p', version: 1, closed: false, canEdit: true, items: {} }
    for (const data of [saved, { ...saved, projectId: 'other', version: 2 }, { ...saved, version: 0, closed: true }]) {
      read.mockResolvedValueOnce({ data })
      await expect(readAnalysis('p', 1)).rejects.toThrow()
    }
    const closed = { ...saved, closed: true, canEdit: false }
    read.mockResolvedValueOnce({ data: closed })
    expect(await readAnalysis('p', 1)).toEqual(closed)
  })

  it('重载返回前若已有更新版本，不再发布迟来的结果', async () => {
    const publish = vi.fn()
    const latest = { ...settings, version: 5 }
    vi.spyOn(axios, 'get').mockResolvedValue({ data: latest })
    let current = 4
    const reload = createConflictReload('/approval-settings', settings, publish, (v) => v >= current)
    const pending = reload(4)
    current = 6
    expect(await pending).toBeUndefined()
    expect(publish).not.toHaveBeenCalled()
  })

  it('网络失败、过期版本及无效配置均不替换编辑基线，只接纳新的有效响应', async () => {
    const read = vi.spyOn(axios, 'get')
    const publish = vi.fn().mockResolvedValue(undefined)
    const reload = createConflictReload('/approval-settings', settings, publish)
    read.mockRejectedValueOnce(new Error('offline'))
    expect(await reload(4)).toBeUndefined()
    const route = { id: 'one', name: '标准', allowSelfApproval: true, steps: [{ label: '初审', userId: 'one' }] }
    const latest = { ...settings, version: 5, defaultRouteId: route.id, routes: [route] }
    for (const data of [{ ...settings, version: 3 }, settings, { version: 5 }, { version: 5, steps: [] },
      { ...settings, version: 5, defaultRouteId: 'missing' },
      { ...latest, routes: [{ ...route, allowSelfApproval: 'true' }] },
      { ...latest, routes: [{ ...route, allowSelfApproval: null }] }]) {
      read.mockResolvedValueOnce({ data })
      expect(await reload(4)).toBeUndefined()
    }
    expect(publish).not.toHaveBeenCalled()
    read.mockResolvedValueOnce({ data: latest })
    expect(await reload(4)).toEqual(latest)
    expect(publish).toHaveBeenCalledExactlyOnceWith(latest, { revalidate: false })
  })
})
