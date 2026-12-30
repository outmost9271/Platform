import { readPhase } from '@Shared/utils/readPhase'
import { validApprovalSettings, type ApprovalConfiguration } from '../api/projectApi'
import { normalizeRoute, type ResolvedRoute } from './approvalRoutes'

type ChainState =
  | { status: 'pending' | 'failed' | 'unconfigured'; route?: never }
  | { status: 'ready' | 'refreshing'; route: ResolvedRoute; assigned: boolean; version: number }

export function approvalChainState(
  data: ApprovalConfiguration | undefined,
  error: unknown,
  validating: boolean,
  userId: string
): ChainState {
  if (data !== undefined && !validApprovalSettings(data)) return { status: 'failed' }
  const phase = readPhase({ hasData: Boolean(data), empty: data?.routes.length === 0, error, validating })
  if (phase === 'failed' || phase === 'stale') return { status: 'failed' }
  if (phase === 'empty') return { status: 'unconfigured' }
  // Preview the actual submitter's route, including an explicit assignment to today's default.
  if (data && (phase === 'ready' || phase === 'refreshing')) {
    const assignment = data.assignments.find((entry) => entry.userId === userId)
    const id = assignment?.routeId ?? data.defaultRouteId
    const route = data.routes.find((item) => item.id === id)
    if (route) return { status: phase, route: normalizeRoute(route), assigned: Boolean(assignment), version: data.version }
    return { status: 'failed' }
  }
  return { status: 'pending' }
}

export type ApprovalChain = ChainState & { retry: () => void; retrying: boolean }
