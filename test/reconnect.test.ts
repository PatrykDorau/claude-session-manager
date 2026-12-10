import { describe, it, expect } from 'vitest'
import { nextReconnectingSince } from '../src/renderer/src/dashboard/terminal/reconnect'

describe('nextReconnectingSince', () => {
  it('starts the state when a chunk ends with the reconnect line', () => {
    expect(nextReconnectingSince('Reconnecting to 12bcbe86…\r\n', null, 1000)).toBe(1000)
  })

  it('keeps the first timestamp while the line repeats', () => {
    expect(nextReconnectingSince('Reconnecting to 12bcbe86…\r\n', 1000, 5000)).toBe(1000)
  })

  it('ignores ANSI escapes after the reconnect line', () => {
    expect(nextReconnectingSince('Reconnecting to 12bcbe86…\r\n\x1b[?25h\x1b[0m', null, 1000)).toBe(
      1000
    )
  })

  it('clears the state when visible output follows the line in the same chunk', () => {
    expect(
      nextReconnectingSince('Reconnecting to 12bcbe86…\r\n\x1b[2J> prompt', null, 1000)
    ).toBeNull()
  })

  it('clears the state on any later chunk without the line', () => {
    expect(nextReconnectingSince('\x1b[2J> prompt', 1000, 3000)).toBeNull()
  })
})
