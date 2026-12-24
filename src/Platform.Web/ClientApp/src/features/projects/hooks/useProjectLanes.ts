import { useCallback, useRef, useState } from 'react'
import useSWR from 'swr'
import { isResourceUnavailable } from '@Shared/api/httpError'
import { loadProjectsData, projectsBaseUrl, projectsPageSize, type ProjectListResponse, type ProjectStatus } from '../api/projectApi'
import { laneQuery } from '../model/projectBoard'
import type { ProjectFilters } from '../model/projectFilters'

interface LanePosition { page: number; top: number }
export interface GroupedPosition {
  expanded: ProjectStatus | null
  sprint: LanePosition
  highRisk: LanePosition
  committed: LanePosition
}

interface Scope {
  enabled: boolean
  filters: ProjectFilters
  search: string
}

function useLane(status: ProjectStatus, scope: Scope, initial?: LanePosition) {
  const [page, setPage] = useState(initial?.page ?? 1)
  const offset = useRef(initial?.top ?? 0)
  const viewport = useRef<HTMLDivElement | null>(null)
  // Snapshot the live viewport: a scroll event can arrive after the detail link was followed.
  const attach = useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    viewport.current = node
    node.scrollTop = offset.current
    return () => {
      offset.current = node.scrollTop
      viewport.current = null
    }
  }, [])
  const move = (next: number) => {
    offset.current = 0
    if (viewport.current) viewport.current.scrollTop = 0
    setPage(next)
  }
  const query = scope.enabled && laneQuery(status, page, scope.search, scope.filters)
  const request = useSWR<ProjectListResponse>(query ? `${projectsBaseUrl}?${query}` : null, loadProjectsData, {
    keepPreviousData: false, shouldRetryOnError: false, dedupingInterval: 0,
    onSuccess: ({ total }) => {
      const last = Math.max(1, Math.ceil(total / projectsPageSize))
      if (page > last) move(last)
    },
  })
  return {
    status, page, move, attach, enabled: Boolean(query),
    data: query && !isResourceUnavailable(request.error) ? request.data : undefined,
    error: query ? request.error : undefined,
    loading: request.isValidating,
    refresh: () => { if (query) void request.mutate() },
    position: () => ({ page, top: viewport.current?.scrollTop ?? offset.current }),
  }
}

export type ProjectLane = ReturnType<typeof useLane>

// Each lane reads its own server page. The board endpoint, not these pages, supplies all totals.
export function useProjectLanes(scope: Scope, initial?: GroupedPosition) {
  const [expanded, setExpanded] = useState(initial?.expanded ?? null)
  const sprint = useLane('sprint', scope, initial?.sprint)
  const highRisk = useLane('highRisk', scope, initial?.highRisk)
  const committed = useLane('committed', scope, initial?.committed)
  const lanes = [sprint, highRisk, committed]
  const reset = () => {
    lanes.forEach(lane => lane.move(1))
    setExpanded(null)
  }
  return {
    lanes, expanded, setExpanded, reset,
    unavailable: lanes.find(lane => isResourceUnavailable(lane.error))?.error,
    loading: lanes.some(lane => lane.loading),
    refresh: () => lanes.forEach(lane => lane.refresh()),
    position: (): GroupedPosition => ({
      expanded, sprint: sprint.position(), highRisk: highRisk.position(), committed: committed.position(),
    }),
  }
}
