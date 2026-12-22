import { describe, it, expect } from 'vitest'
import {
  idleHosts,
  isChromeInUse,
  CHROME_INPUT_MS,
  HOST_IDLE_MS
} from '../src/main/devserver/hostidle'

describe('isChromeInUse', () => {
  const now = 10_000_000

  it('is not in use without pages', () => {
    expect(isChromeInUse([], now)).toBe(false)
  })

  it('is in use while a page has focus', () => {
    expect(isChromeInUse([{ isFocused: true, lastInputAt: null }], now)).toBe(true)
  })

  it('is in use after a recent input', () => {
    expect(isChromeInUse([{ isFocused: false, lastInputAt: now - CHROME_INPUT_MS + 1 }], now)).toBe(
      true
    )
  })

  it('is not in use once the input is old enough', () => {
    expect(isChromeInUse([{ isFocused: false, lastInputAt: now - CHROME_INPUT_MS }], now)).toBe(
      false
    )
  })

  it('is not in use for an unfocused page without input', () => {
    expect(isChromeInUse([{ isFocused: false, lastInputAt: null }], now)).toBe(false)
  })

  it('waits an hour before closing', () => {
    expect(HOST_IDLE_MS).toBe(3_600_000)
  })
})

describe('idleHosts', () => {
  it('starts the idle clock for a host without a live session and keeps it open', () => {
    expect(idleHosts(['A-1'], new Set(), {}, 1000)).toEqual({ toClose: [], idleSince: { 'A-1': 1000 } })
  })

  it('closes a host whose ticket had no live session for the whole idle time', () => {
    const result = idleHosts(['A-1'], new Set(), { 'A-1': 1000 }, 1000 + HOST_IDLE_MS)
    expect(result).toEqual({ toClose: ['A-1'], idleSince: {} })
  })

  it('resets the clock when the ticket has a live session again', () => {
    expect(idleHosts(['A-1'], new Set(['A-1']), { 'A-1': 1000 }, 1000 + HOST_IDLE_MS)).toEqual({ toClose: [], idleSince: {} })
  })

  it('forgets hosts that are no longer open', () => {
    expect(idleHosts([], new Set(), { 'A-1': 1000 }, 2000)).toEqual({ toClose: [], idleSince: {} })
  })
})
