import { describe, expect, it } from 'vitest'
import { approvalChainState } from './approvalChain'
import { addRoute, assignRoute, editRoutes, routeErrors, routePayload, sameSettings } from './approvalRoutes'
import { approvalSettingsKey, type ApprovalConfiguration } from '../api/projectApi'

const empty: ApprovalConfiguration = { version: 1, routes: [], defaultRouteId: null, assignments: [] }
const steps = [{ label: '初审', userId: 'a' }, { label: '复核', userId: 'b' }]
const standard = { id: 'standard', name: '标准审批', steps }
const special = { id: 'special', name: '专项审批', allowSelfApproval: true, steps: [steps[1], steps[0]] }
const configured: ApprovalConfiguration = {
  version: 2, routes: [standard, special], defaultRouteId: standard.id,
  assignments: [{ userId: 'sales', routeId: special.id }],
}

describe('报价提交前的审批配置', () => {
  it('首载、复核中的空缓存和失败都不能推断为未配置', () => {
    expect(approvalChainState(undefined, undefined, true, 'sales')).toEqual({ status: 'pending' })
    expect(approvalChainState(empty, undefined, true, 'sales')).toEqual({ status: 'pending' })
    for (const data of [undefined, empty, configured]) {
      expect(approvalChainState(data, new Error('offline'), false, 'sales')).toEqual({ status: 'failed' })
    }
    expect(approvalChainState(empty, undefined, false, 'sales')).toEqual({ status: 'unconfigured' })
  })

  it('复核期间保留预览；只用当前提交人的指定路线，未指定则用全局默认', () => {
    expect(approvalChainState(configured, undefined, true, 'sales')).toMatchObject({ status: 'refreshing', route: special })
    expect(approvalChainState(configured, undefined, false, 'sales')).toEqual({ status: 'ready', route: special, assigned: true, version: 2 })
    expect(approvalChainState(configured, undefined, false, 'other')).toEqual({
      status: 'ready', route: { ...standard, allowSelfApproval: false }, assigned: false, version: 2,
    })
    const key = approvalSettingsKey({ userId: 'sales', isAdmin: true })
    expect(key).not.toEqual(approvalSettingsKey({ userId: 'other', isAdmin: true }))
    expect(key).not.toEqual(approvalSettingsKey({ userId: 'sales', isAdmin: false }))
  })

  it('允许一至十名不同的审批人；开启自审也不能出现空级、重复或越界', () => {
    const levels = Array.from({ length: 11 }, (_, i) => ({ label: `审批 ${i + 1}`, userId: `user-${i}` }))
    const preview = (steps: typeof levels, allowSelfApproval: boolean) => approvalChainState({
      ...configured, routes: [standard, { ...special, steps, allowSelfApproval }],
    }, null, false, 'sales')
    for (const steps of [[levels[0]], levels.slice(0, 10)]) {
      expect(preview(steps, false)).toMatchObject({ status: 'ready', route: { steps, allowSelfApproval: false } })
    }
    const own = [{ label: '核价', userId: 'sales' }]
    expect(preview(own, true)).toMatchObject({ status: 'ready', route: { steps: own, allowSelfApproval: true } })
    for (const steps of [[], [{ label: '初审', userId: '' }], [levels[0], levels[0]], levels]) {
      expect(preview(steps, true)).toEqual({ status: 'failed' })
    }
  })

  it('无效引用、缺省默认、重复指派或重复路线不能回退为可提交', () => {
    for (const patch of [
      { defaultRouteId: null }, { defaultRouteId: 'missing' }, { routes: [standard, standard] },
      { assignments: [{ userId: 'sales', routeId: 'missing' }] },
      { assignments: [...configured.assignments, { userId: 'sales', routeId: 'standard' }] },
    ]) expect(approvalChainState({ ...configured, ...patch }, undefined, false, 'sales')).toEqual({ status: 'failed' })
  })
})

describe('审批路线与指派草稿', () => {
  it('第一条自动设为默认，后续添加不改变默认，保存不发送编辑键', () => {
    const first = addRoute(editRoutes(empty), 'a')
    const second = addRoute(first, 'b')
    expect(first.defaultRouteId).toBe('a')
    expect(second.defaultRouteId).toBe('a')
    expect(second.routes[1].steps).toHaveLength(1)
    expect(second.routes[1].allowSelfApproval).toBe(false)
    expect(routePayload(editRoutes(configured))).toEqual({ ...configured, routes: [{ ...standard, allowSelfApproval: false }, special] })
  })

  it('只切换一条路线的自审开关也算修改，改回原值后恢复干净状态', () => {
    const base = editRoutes(configured)
    const draft = editRoutes(configured)
    draft.routes[1].allowSelfApproval = false
    expect(sameSettings(base, draft)).toBe(false)
    expect(routePayload(draft).routes.map((route) => route.allowSelfApproval)).toEqual([false, false])
    draft.routes[1].allowSelfApproval = true
    expect(sameSettings(base, draft)).toBe(true)
  })

  it('改派覆盖旧绑定；显式指定默认与跟随默认的行为不同，取消后恢复跟随', () => {
    const base = editRoutes(configured)
    const fixed = assignRoute(base, 'sales', standard.id)
    expect(fixed.assignments).toEqual([{ userId: 'sales', routeId: standard.id }])
    const switched = { ...fixed, defaultRouteId: special.id }
    expect(approvalChainState(switched, null, false, 'sales').route?.id).toBe(standard.id)
    const inherited = assignRoute(switched, 'sales', null)
    expect(approvalChainState(inherited, null, false, 'sales').route?.id).toBe(special.id)
    expect(sameSettings(base, assignRoute(fixed, 'sales', special.id))).toBe(true)
  })

  it('校验未选择的路线；跨路线可复用审批人，路线名称不能重复', () => {
    const { routes } = editRoutes(configured)
    const errors = () => routeErrors(routes, new Set(['a', 'b']), (zh) => zh)
    expect(errors().map(({ field }) => field)).toEqual([undefined, undefined])
    routes[1].name = '  标准审批 '
    routes[1].steps[1].userId = 'b'
    expect(errors()[1].field).toBe('name')
    routes[1].name = ' 专项审批 '
    expect(errors()[1].field).toBe('1-userId')
    expect(routePayload({ ...configured, routes }).routes[1].name).toBe('专项审批')
  })
})
