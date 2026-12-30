import type { ApprovalConfiguration, ApprovalRoute, ApprovalStepConfig } from '../api/projectApi'

type Level = ApprovalStepConfig & { key: number }
export type ResolvedRoute = ApprovalRoute & { allowSelfApproval: boolean }
export type EditableRoute = Omit<ResolvedRoute, 'steps'> & { steps: Level[] }
export type RouteDraft = Omit<ApprovalConfiguration, 'routes'> & { routes: EditableRoute[] }
export const minLevels = 1
export const maxLevels = 10

export function normalizeRoute(route: ApprovalRoute): ResolvedRoute {
  return { ...route, allowSelfApproval: route.allowSelfApproval === true }
}

export function editRoutes(settings: ApprovalConfiguration): RouteDraft {
  return {
    ...settings,
    routes: settings.routes.map((route) => ({ ...normalizeRoute(route), steps: route.steps.map((step, key) => ({ ...step, key })) })),
  }
}

export function addRoute(settings: RouteDraft, id: string): RouteDraft {
  const steps = Array.from({ length: minLevels }, (_, key) => ({ key, label: '', userId: '' }))
  const route = { id, name: '', allowSelfApproval: false, steps }
  return { ...settings, routes: [...settings.routes, route], defaultRouteId: settings.defaultRouteId ?? id }
}

// Following the default is the absence of an assignment, not a copy of the current default's ID.
export function assignRoute(settings: RouteDraft, userId: string, routeId: string | null): RouteDraft {
  const assignments = settings.assignments.filter((entry) => entry.userId !== userId)
  if (routeId !== null) assignments.push({ userId, routeId })
  return { ...settings, assignments }
}

export function routePayload(settings: RouteDraft): ApprovalConfiguration {
  const routes = settings.routes.map<ResolvedRoute>(({ id, name, allowSelfApproval, steps }) => ({
    id, name: name.trim(), allowSelfApproval, steps: steps.map(({ label, userId }) => ({ label: label.trim(), userId })),
  }))
  return { version: settings.version, routes, defaultRouteId: settings.defaultRouteId, assignments: settings.assignments }
}

export function sameSettings(a: RouteDraft, b: RouteDraft) {
  if (a.defaultRouteId !== b.defaultRouteId || a.routes.length !== b.routes.length || a.assignments.length !== b.assignments.length) return false
  const assigned = new Map(a.assignments.map(({ userId, routeId }) => [userId, routeId]))
  return b.assignments.every(({ userId, routeId }) => assigned.get(userId) === routeId) && a.routes.every((route, index) => {
    const other = b.routes[index]
    return route.id === other.id && route.name === other.name && route.allowSelfApproval === other.allowSelfApproval &&
      route.steps.length === other.steps.length &&
      route.steps.every((step, i) => step.label === other.steps[i].label && step.userId === other.steps[i].userId)
  })
}

export function routeErrors(routes: EditableRoute[], available: ReadonlySet<string>, text: (zh: string, en: string) => string) {
  const names = new Set<string>()
  return routes.map((route) => {
    const name = route.name.trim()
    const normalized = name.toLowerCase()
    const nameError = !name ? text('请填写路线名称', 'Enter a route name')
      : name.length > 100 ? text('路线名称不能超过 100 字', 'Use at most 100 characters')
      : names.has(normalized) ? text('路线名称重复，请更换名称', 'Route names must be unique') : undefined
    names.add(normalized)
    const levels = route.steps.map(({ label, userId }, index) => {
      const first = route.steps.findIndex((level) => level.userId === userId)
      return {
        label: !label.trim() ? text('请填写层级名称', 'Enter a step name')
          : label.trim().length > 100 ? text('层级名称不能超过 100 字', 'Use at most 100 characters') : undefined,
        userId: !userId ? text('请选择审批人', 'Choose an approver')
          : first < index ? text(`与第 ${first + 1} 级审批人重复`, `Already assigned to step ${first + 1}`)
          : !available.has(userId) ? text('该账号已不可用，请重新选择审批人', 'Choose an available approver') : undefined,
      }
    })
    const first = levels.findIndex((level) => level.label || level.userId)
    const field = nameError ? 'name' : first < 0 ? undefined : `${first}-${levels[first].label ? 'label' : 'userId'}`
    return { name: nameError, levels, field }
  })
}
