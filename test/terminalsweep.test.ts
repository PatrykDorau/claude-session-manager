import { describe, it, expect } from 'vitest'
import { staleTerminals, TERMINAL_IDLE_MS, MAX_OPEN_TERMINALS } from '../src/main/terminal/terminalsweep'

const NOW = 1_000_000_000
const MINUTE = 60_000
const HOUR = 60 * MINUTE

describe('staleTerminals', () => {
  it('keeps a terminal unused for 2 hours', () => {
    const lastUseAt = (): number => NOW - 2 * HOUR
    expect(staleTerminals(['a'], lastUseAt, NOW)).toEqual([])
  })

  it('returns a terminal unused for more than 3 hours', () => {
    const lastUseAt = (id: string): number => (id === 'old' ? NOW - 3 * HOUR - MINUTE : NOW)
    expect(staleTerminals(['old', 'fresh'], lastUseAt, NOW)).toEqual(['old'])
  })

  it('ignores a terminal with no use time', () => {
    const lastUseAt = (): null => null
    expect(staleTerminals(['a'], lastUseAt, NOW)).toEqual([])
  })

  it('uses a 3 hour threshold and a limit of 8 open terminals', () => {
    expect(TERMINAL_IDLE_MS).toBe(3 * HOUR)
    expect(MAX_OPEN_TERMINALS).toBe(8)
  })

  it('closes the oldest idle terminals when more than 8 are open', () => {
    const ids = ['t0', 't1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9']
    const lastUseAt = (id: string): number => NOW - Number(id.slice(1)) * 10 * MINUTE
    expect(staleTerminals(ids, lastUseAt, NOW)).toEqual(['t9', 't8'])
  })

  it('never closes a terminal used in the last 5 minutes to meet the limit', () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']
    const lastUseAt = (): number => NOW - MINUTE
    expect(staleTerminals(ids, lastUseAt, NOW)).toEqual([])
  })
})
