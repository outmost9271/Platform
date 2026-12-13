import { readPhase } from '@Utils/readPhase'
import type { ApprovalConfiguration, ApprovalStepConfig } from './projectApi'

type ChainState =
  | { status: 'pending' | 'failed' | 'unconfigured'; steps?: never }
  | { status: 'ready' | 'refreshing'; steps: ApprovalStepConfig[] }

export function approvalChainState(
  data: ApprovalConfiguration | undefined,
  error: unknown,
  validating: boolean
): ChainState {
  if (data && (!Number.isSafeInteger(data.version) || !Array.isArray(data.steps))) return { status: 'failed' }
  const phase = readPhase({ hasData: Boolean(data), empty: Boolean(data && data.steps.length < 2), error, validating })
  if (phase === 'failed' || phase === 'stale') return { status: 'failed' }
  if (phase === 'empty') return { status: 'unconfigured' }
  // A cached chain may be previewed during verification, but cannot authorize submission.
  if (data && (phase === 'ready' || phase === 'refreshing')) return { status: phase, steps: data.steps }
  return { status: 'pending' }
}

export type ApprovalChain = ChainState & { retry: () => void; retrying: boolean }
