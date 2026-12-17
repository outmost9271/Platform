import { describe, expect, it } from 'vitest'
import { invalidRange, isBusinessDate, readTicketFilters, writeTicketFilters } from './ticketFilters'
import { clearTicketDrafts, getTicketDraft, putTicketDraft, setTicketDraftOwner } from './ticketDrafts'
import { newTicketOperationId } from '../hooks/useTicketMutation'

describe('service ticket query and session state', () => {
  it('omits defaults and canonicalizes the supported parameters', () => {
    const query = new URLSearchParams('page=0&status=all&startTo=2026-02-30&productLineId=bad&priority=p2&unknown=1&q=%20问题%20')
    expect(writeTicketFilters(readTicketFilters(query), true).toString()).toBe('section=service-tickets&q=%E9%97%AE%E9%A2%98')
    expect(readTicketFilters(new URLSearchParams(`q=${'长'.repeat(150)}`)).q).toHaveLength(120)
    expect(readTicketFilters(new URLSearchParams('page=2147483648')).page).toBe(1)
    expect(readTicketFilters(new URLSearchParams('page=12')).page).toBe(12)
  })
  it('keeps a reversed date range present but flags it for the caller', () => {
    const range = readTicketFilters(new URLSearchParams('startFrom=2026-12-10&startTo=2026-12-08'))
    expect(invalidRange(range)).toBe(true)
    expect(writeTicketFilters(range).get('startTo')).toBe('2026-12-08')
    expect(isBusinessDate('0001-01-01')).toBe(false)
    expect(isBusinessDate('0001-01-02')).toBe(true)
    expect(isBusinessDate('1900-02-29')).toBe(false)
    expect(isBusinessDate('2000-02-29')).toBe(true)
  })
  it('isolates retained inputs by account and snapshots mutable input', () => {
    setTicketDraftOwner('one')
    const draft = { content: '原内容' }
    putTicketDraft('one', 'ticket:follow-up', draft)
    draft.content = '已覆盖'
    expect(getTicketDraft('two', 'ticket:follow-up')).toBeUndefined()
    expect(getTicketDraft('one', 'ticket:follow-up')).toEqual({ content: '原内容' })
    setTicketDraftOwner('two')
    setTicketDraftOwner('one')
    expect(getTicketDraft('one', 'ticket:follow-up')).toBeUndefined()
    clearTicketDrafts()
  })
  it('creates distinct version-four operation identifiers', () => {
    const keys = Array.from({ length: 24 }, () => newTicketOperationId())
    expect(new Set(keys).size).toBe(keys.length)
    for (const key of keys) expect(key).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
  })
})
