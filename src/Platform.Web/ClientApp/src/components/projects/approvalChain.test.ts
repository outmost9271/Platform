import { describe, expect, it } from 'vitest'
import { approvalChainState } from './approvalChain'

const empty = { version: 1, steps: [] }
const configured = { version: 2, steps: [{ label: '初审', userId: 'a' }, { label: '复核', userId: 'b' }] }

describe('报价提交前的审批配置', () => {
  it('首载、复核中的空缓存和失败都不能推断为未配置', () => {
    expect(approvalChainState(undefined, undefined, true)).toEqual({ status: 'pending' })
    expect(approvalChainState(empty, undefined, true)).toEqual({ status: 'pending' })
    for (const data of [undefined, empty, configured]) {
      expect(approvalChainState(data, new Error('offline'), false)).toEqual({ status: 'failed' })
    }
    expect(approvalChainState(empty, undefined, false)).toEqual({ status: 'unconfigured' })
  })

  it('同键复核保留已有链预览，只有核实有效后才允许提交', () => {
    expect(approvalChainState(configured, undefined, true)).toEqual({ status: 'refreshing', steps: configured.steps })
    expect(approvalChainState(configured, undefined, false)).toEqual({ status: 'ready', steps: configured.steps })
  })
})
