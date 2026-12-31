import { useCallback, useRef, useState } from 'react'
import useSWR from 'swr'
import { isResourceUnavailable } from '@Shared/api/httpError'
import {
  loadProjectsData,
  projectsBaseUrl,
  projectsPageSize,
  type ProjectListResponse,
  type ProjectStatus,
} from '../api/projectApi'
import { laneQuery } from '../model/projectBoard'
import type { ProjectFilters } from '../model/projectFilters'

interface LanePosition {
  page: number
  top: number
}

export type GroupedPosition = {
  expanded: ProjectStatus | null
  sprintLowRisk: boolean | null
} & Record<ProjectStatus, LanePosition>

export interface ProjectLane {
  status: ProjectStatus
  page: number
  move: (page: number) => void
  attach: (node: HTMLElement | null) => void
  enabled: boolean
  data: ProjectListResponse | undefined
  error: unknown
  loading: boolean
  refresh: () => void
  position: () => LanePosition
}

interface LaneOptions {
  enabled: boolean
  filters: ProjectFilters
  search: string
}

function useLane(
  status: ProjectStatus,
  { enabled, filters, search }: LaneOptions,
  initial?: LanePosition,
  sprintLowRisk?: boolean | null,
): ProjectLane & { reset: () => void } {
  const [page, setPage] = useState(initial?.page ?? 1)
  const container = useRef<HTMLElement | null>(null)
  const pendingTop = useRef(initial?.top ?? 0)

  const query = enabled ? laneQuery(status, page, search, filters, sprintLowRisk) : null
  const key = query ? `${projectsBaseUrl}?${query}` : null

  const request = useSWR<ProjectListResponse>(key, loadProjectsData, {
    keepPreviousData: false,
    shouldRetryOnError: false,
    dedupingInterval: 0,
    onSuccess: (response) => {
      const lastPage = Math.max(1, Math.ceil(response.total / projectsPageSize))
      if (page > lastPage) move(lastPage)
    },
  })

  const data = query && !isResourceUnavailable(request.error) ? request.data : undefined

  // The scroll region mounts with its rows. Remember hidden siblings when one lane expands.
  const attach = useCallback((node: HTMLElement | null) => {
    if (container.current) pendingTop.current = container.current.scrollTop
    container.current = node
    if (node) node.scrollTop = pendingTop.current
  }, [])

  const move = useCallback((nextPage: number) => {
    pendingTop.current = 0
    if (container.current) container.current.scrollTop = 0
    setPage(nextPage)
  }, [])

  const reset = useCallback(() => move(1), [move])

  const refresh = useCallback(() => {
    if (key) void request.mutate()
  }, [key, request.mutate])

  const position = useCallback((): LanePosition => ({
    page,
    top: container.current?.scrollTop ?? pendingTop.current,
  }), [page])

  return {
    status,
    page,
    move,
    attach,
    enabled: Boolean(query),
    data,
    error: query ? request.error : undefined,
    loading: Boolean(query) && request.isValidating,
    refresh,
    position,
    reset,
  }
}

export function useProjectLanes(options: LaneOptions, initial?: GroupedPosition) {
  const [expanded, setExpanded] = useState<ProjectStatus | null>(initial?.expanded ?? null)
  const [sprintLowRisk, setSprintLowRisk] = useState(initial?.sprintLowRisk ?? null)
  const sprint = useLane('sprint', options, initial?.sprint, sprintLowRisk)
  const highRisk = useLane('highRisk', options, initial?.highRisk)
  const committed = useLane('committed', options, initial?.committed)

  const lanes: ProjectLane[] = [sprint, highRisk, committed]
  const unavailable = lanes.find((lane) => isResourceUnavailable(lane.error))?.error
  const loading = lanes.some((lane) => lane.loading)

  const changeSprintRisk = (value: boolean | null) => {
    if (value === sprintLowRisk) return
    setSprintLowRisk(value)
    sprint.reset()
  }

  const reset = useCallback(({ clearSprintRisk = false } = {}) => {
    if (clearSprintRisk) setSprintLowRisk(null)
    setExpanded(null)
    sprint.reset()
    highRisk.reset()
    committed.reset()
  }, [sprint.reset, highRisk.reset, committed.reset])

  const refresh = useCallback(() => {
    sprint.refresh()
    highRisk.refresh()
    committed.refresh()
  }, [sprint.refresh, highRisk.refresh, committed.refresh])

  const position = useCallback((): GroupedPosition => ({
    expanded,
    sprintLowRisk,
    sprint: sprint.position(),
    highRisk: highRisk.position(),
    committed: committed.position(),
  }), [expanded, sprintLowRisk, sprint.position, highRisk.position, committed.position])

  return {
    lanes, expanded, setExpanded, reset, unavailable, loading, refresh, position,
    sprintRisk: { value: sprintLowRisk, onChange: changeSprintRisk },
  }
}
