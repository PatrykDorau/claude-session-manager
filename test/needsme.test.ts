import { describe, it, expect } from 'vitest'
import { needsMeEntries } from '../src/renderer/src/dashboard/panel/needsme'
import type { Session } from '../src/renderer/src/types'

const s = (id: string, over: Partial<Session> = {}): Session =>
  ({
    id,
    isLive: true,
    status: 'idle',
    lastActive: 0,
    ticket: null,
    continuedAs: null,
    ...over
  }) as Session

const isCheckout = (x: Session): boolean => x.status === 'checkout'
const isNever = (): boolean => false
const idOf = (e: { session: Session }): string => e.session.id
const kindOf = (e: { kind: string }): string => e.kind

describe('needsMeEntries', () => {
  it('puts waiting before turns, oldest first', () => {
    const sessions = [
      s('a', { status: 'checkout' }),
      s('b', { status: 'waiting' }),
      s('c', { status: 'waiting' }),
      s('d', { status: 'checkout' })
    ]
    const result = needsMeEntries(sessions, isCheckout, { b: 30, c: 10 }, { a: 5, d: 2 }, 100)
    expect(result.map(idOf)).toEqual(['c', 'b', 'd', 'a'])
    expect(result.map(kindOf)).toEqual(['waiting', 'waiting', 'turn', 'turn'])
  })

  it('skips sessions that need nothing', () => {
    const sessions = [s('a'), s('b', { status: 'working' }), s('c', { status: 'checkout' })]
    expect(needsMeEntries(sessions, isNever, {}, {}, 100)).toEqual([])
  })

  it('skips sessions that are not live', () => {
    const sessions = [s('a', { status: 'waiting', isLive: false })]
    expect(needsMeEntries(sessions, isCheckout, { a: 1 }, {}, 100)).toEqual([])
  })

  it('uses now for a waiting session without a start', () => {
    const result = needsMeEntries([s('a', { status: 'waiting' })], isNever, {}, {}, 99)
    expect(result[0].since).toBe(99)
  })

  it('falls back to lastActive for a turn without an end', () => {
    const result = needsMeEntries(
      [s('a', { status: 'checkout', lastActive: 7 })],
      isCheckout,
      {},
      {},
      100
    )
    expect(result[0].since).toBe(7)
  })
})
