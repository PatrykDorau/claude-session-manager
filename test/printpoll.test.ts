import { describe, it, expect } from 'vitest'
import { MODE_SETTLE_TRIES, PRINT_POLL_MS, isModeSettling, isPollActive, isPinnedToBottom, isTakeOverOpenable } from '../src/renderer/src/dashboard/terminal/printpoll'

describe('isPollActive', () => {
  it('polls every 3000 ms', () => {
    expect(PRINT_POLL_MS).toBe(3000)
  })

  it.each([
    [true, true, true, true],
    [false, true, true, false],
    [true, false, true, false],
    [true, true, false, false],
    [false, false, true, false],
    [false, true, false, false],
    [true, false, false, false],
    [false, false, false, false]
  ])('host %s, document %s, running %s gives %s', (isHostVisible, isDocVisible, isRunning, expected) => {
    expect(isPollActive(isHostVisible, isDocVisible, isRunning)).toBe(expected)
  })
})

describe('isModeSettling', () => {
  it('waits while the mode still says print or external', () => {
    expect(isModeSettling('print', 0)).toBe(true)
    expect(isModeSettling('external', MODE_SETTLE_TRIES - 1)).toBe(true)
  })

  it('stops waiting after the last try', () => {
    expect(isModeSettling('external', MODE_SETTLE_TRIES)).toBe(false)
  })

  it('is settled for any other mode', () => {
    expect(isModeSettling('resume', 0)).toBe(false)
    expect(isModeSettling('attach', 0)).toBe(false)
  })
})

describe('isTakeOverOpenable', () => {
  it('keeps the take-over while the session still runs in another terminal', () => {
    expect(isTakeOverOpenable('external')).toBe(false)
  })

  it('opens the take-over for any other mode', () => {
    expect(isTakeOverOpenable('resume')).toBe(true)
    expect(isTakeOverOpenable('print')).toBe(true)
  })
})

describe('isPinnedToBottom', () => {
  it('is true at the bottom', () => {
    expect(isPinnedToBottom(600, 400, 1000)).toBe(true)
  })

  it('is true within 24 px of the bottom', () => {
    expect(isPinnedToBottom(576, 400, 1000)).toBe(true)
  })

  it('is false further than 24 px from the bottom', () => {
    expect(isPinnedToBottom(575, 400, 1000)).toBe(false)
  })

  it('is true when the content fits without scrolling', () => {
    expect(isPinnedToBottom(0, 400, 300)).toBe(true)
  })
})
