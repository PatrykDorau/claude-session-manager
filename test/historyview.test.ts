import { describe, expect, it } from 'vitest'
import {
  SEARCH_DEBOUNCE_MS,
  fetchedLabel,
  isFetchChanged,
  lineChip,
  shortDate,
  summaryLabel,
  ticketKeyOf
} from '../src/renderer/src/dashboard/history/history'
import type { Freshness, LineContainment, TicketRepoSummary } from '../src/renderer/src/types'

const NOW = new Date(2026, 11, 16, 12, 0, 0).getTime()
const MINUTE = 60 * 1000

const fresh = (over: Partial<Freshness> = {}): Freshness => ({
  repo: 'C:/repo',
  fetchedAt: null,
  error: null,
  isFetching: false,
  ...over
})

const line = (over: Partial<LineContainment> = {}): LineContainment => ({
  ref: 'origin/develop',
  label: 'develop',
  state: 'yes',
  copySha: null,
  ...over
})

describe('fetchedLabel', () => {
  it('uses the oldest fetch time', () => {
    const list = [fresh({ fetchedAt: NOW - 2 * MINUTE }), fresh({ fetchedAt: NOW - 4 * MINUTE })]
    expect(fetchedLabel(list, NOW)).toBe('fetched 4 min ago')
  })

  it('skips repos that were never fetched', () => {
    const list = [fresh(), fresh({ fetchedAt: NOW - 4 * MINUTE })]
    expect(fetchedLabel(list, NOW)).toBe('fetched 4 min ago')
  })

  it('says never fetched when no repo has a fetch time', () => {
    expect(fetchedLabel([fresh(), fresh()], NOW)).toBe('never fetched')
  })

  it('says fetching while any repo fetches', () => {
    const list = [fresh({ fetchedAt: NOW - 4 * MINUTE }), fresh({ isFetching: true })]
    expect(fetchedLabel(list, NOW)).toBe('fetching…')
  })

  it('says just now under a minute', () => {
    expect(fetchedLabel([fresh({ fetchedAt: NOW - 20 * 1000 })], NOW)).toBe('fetched just now')
  })

  it('switches to hours and days', () => {
    expect(fetchedLabel([fresh({ fetchedAt: NOW - 125 * MINUTE })], NOW)).toBe('fetched 2 h ago')
    expect(fetchedLabel([fresh({ fetchedAt: NOW - 3 * 24 * 60 * MINUTE })], NOW)).toBe(
      'fetched 3 d ago'
    )
  })
})

describe('lineChip', () => {
  it('marks an ancestor with a check', () => {
    expect(lineChip(line())).toEqual({ text: 'develop ✓', title: '', state: 'yes' })
  })

  it('marks a cherry-picked copy with its short hash', () => {
    const chip = lineChip(
      line({ label: 'release/2.4', state: 'copy', copySha: 'abcdef1234567890' })
    )
    expect(chip).toEqual({
      text: 'release/2.4 ✓cp',
      title: 'cherry-picked as abcdef1',
      state: 'copy'
    })
  })

  it('marks an equivalent patch without a hash', () => {
    const chip = lineChip(line({ label: 'release/2.4', state: 'copy' }))
    expect(chip.title).toBe('equivalent patch')
  })

  it('marks a missing line with a cross', () => {
    expect(lineChip(line({ label: 'uat', state: 'no' }))).toEqual({
      text: 'uat ✗',
      title: '',
      state: 'no'
    })
  })
})

describe('summaryLabel', () => {
  it('lists every line as full, partial or none', () => {
    const summary: TicketRepoSummary = {
      repo: 'C:/krs-smarttv',
      repoName: 'krs-smarttv',
      key: 'SOFKRS-1234',
      count: 3,
      lines: [
        { label: 'develop', contained: 3 },
        { label: 'uat', contained: 2 },
        { label: 'master', contained: 0 }
      ]
    }
    expect(summaryLabel(summary)).toBe(
      'krs-smarttv — SOFKRS-1234: 3 commits · develop ✓ uat 2/3 master ✗'
    )
  })

  it('uses the singular for one commit and drops an empty line list', () => {
    const summary: TicketRepoSummary = {
      repo: 'C:/kan',
      repoName: 'kan',
      key: 'SOFKAN-1',
      count: 1,
      lines: []
    }
    expect(summaryLabel(summary)).toBe('kan — SOFKAN-1: 1 commit')
  })
})

describe('shortDate', () => {
  it('formats month and day with leading zeros', () => {
    expect(shortDate(new Date(2026, 0, 5, 23, 59).getTime())).toBe('01-05')
    expect(shortDate(new Date(2026, 11, 10, 14, 2).getTime())).toBe('12-10')
  })
})

describe('ticketKeyOf', () => {
  it('finds the ticket key in a subject', () => {
    expect(ticketKeyOf('fix(player): SOFKRS-1234 keep focus')).toBe('SOFKRS-1234')
    expect(ticketKeyOf('[SOFKAN-77] menu')).toBe('SOFKAN-77')
  })

  it('returns null without a key', () => {
    expect(ticketKeyOf('chore: bump deps')).toBeNull()
    expect(ticketKeyOf('utf-8 fix')).toBeNull()
  })
})

describe('isFetchChanged', () => {
  it('is false when every repo keeps its fetch time', () => {
    const before = [fresh({ repo: 'a', fetchedAt: 1 }), fresh({ repo: 'b', fetchedAt: null })]
    const after = [fresh({ repo: 'b', fetchedAt: null }), fresh({ repo: 'a', fetchedAt: 1 })]
    expect(isFetchChanged(before, after)).toBe(false)
  })

  it('is true when a repo got a newer fetch time', () => {
    const before = [fresh({ repo: 'a', fetchedAt: 1 })]
    expect(isFetchChanged(before, [fresh({ repo: 'a', fetchedAt: 2 })])).toBe(true)
  })

  it('is true when a repo was fetched for the first time or is new', () => {
    const before = [fresh({ repo: 'a', fetchedAt: null })]
    expect(isFetchChanged(before, [fresh({ repo: 'a', fetchedAt: 5 })])).toBe(true)
    expect(isFetchChanged([], [fresh({ repo: 'a', fetchedAt: 5 })])).toBe(true)
  })

  it('is false when a failed fetch leaves the time unchanged', () => {
    const before = [fresh({ repo: 'a', fetchedAt: 1 })]
    const after = [fresh({ repo: 'a', fetchedAt: 1, error: 'offline' })]
    expect(isFetchChanged(before, after)).toBe(false)
  })
})

describe('SEARCH_DEBOUNCE_MS', () => {
  it('is 300 ms', () => {
    expect(SEARCH_DEBOUNCE_MS).toBe(300)
  })
})
