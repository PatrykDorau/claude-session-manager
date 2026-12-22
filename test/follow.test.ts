import { describe, it, expect } from 'vitest'
import { followId, followIds, isSuperseded, barTabs, roleHeadIds } from '../src/renderer/src/dashboard/tasks/follow'
import type { Session } from '../src/renderer/src/types'

const s = (id: string, continuedAs: string | null = null): Session => ({ id, continuedAs }) as Session
const sessions = [s('a', 'b'), s('b'), s('c'), s('d', 'elsewhere')]

describe('followId', () => {
  it('replaces an id that continued as another session', () => {
    expect(followId(sessions, 'a')).toBe('b')
    expect(followId(sessions, 'c')).toBe('c')
    expect(followId(sessions, null)).toBeNull()
    expect(followId(sessions, 'zzz')).toBe('zzz')
    expect(followId(sessions, 'd')).toBe('d')
  })

  it('follows a chain of continuations to the last session', () => {
    expect(followId([s('a', 'b'), s('b', 'c'), s('c')], 'a')).toBe('c')
  })

  it('stops at a session whose continuation is missing', () => {
    expect(followId([s('a', 'gone'), s('b')], 'a')).toBe('a')
    expect(followId([s('a', 'b'), s('b', 'gone')], 'a')).toBe('b')
  })

  it('ends on a cycle', () => {
    expect(['a', 'b']).toContain(followId([s('a', 'b'), s('b', 'a')], 'a'))
  })
})

type Spec = { id: string; name: string; lastActive: number; isLive?: boolean; continuedAs?: string | null }
const make = ({ id, name, lastActive, isLive = false, continuedAs = null }: Spec): Session =>
  ({ id, name, lastActive, isLive, continuedAs }) as Session
const roleOf = (x: Session): string => (/-cr$/.test(x.name ?? '') ? 'cr' : 'main')
const ids = (list: Session[]): string[] => list.map((x) => x.id)

describe('barTabs', () => {
  const m1 = make({ id: 'm1', name: 'K a', lastActive: 100 })
  const m2 = make({ id: 'm2', name: 'K b', lastActive: 300 })
  const c1 = make({ id: 'c1', name: 'K-cr', lastActive: 200 })

  it('keeps the newest session of each role, newest first', () => {
    expect(ids(barTabs([m1, m2, c1], [], roleOf))).toEqual(['m2', 'c1'])
  })

  it('adds opened sessions and sorts them in', () => {
    expect(ids(barTabs([m1, m2, c1], ['m1'], roleOf))).toEqual(['m2', 'c1', 'm1'])
  })

  it('adds live sessions', () => {
    const live1 = make({ id: 'm1', name: 'K a', lastActive: 100, isLive: true })
    expect(ids(barTabs([live1, m2], [], roleOf))).toEqual(['m2', 'm1'])
  })

  it('skips superseded sessions when picking the newest of a role', () => {
    const cleared = make({ id: 'm2', name: 'K b', lastActive: 300, continuedAs: 'm3' })
    const m3 = make({ id: 'm3', name: 'K c', lastActive: 50 })
    expect(ids(barTabs([m1, c1, cleared, m3], [], roleOf))).toEqual(['c1', 'm1'])
  })

  it('shows only the newest main when there is no cr session', () => {
    expect(ids(barTabs([m1, m2], [], roleOf))).toEqual(['m2'])
  })
})

describe('roleHeadIds with side runs', () => {
  const side = (id: string, lastActive: number): Session => ({ id, lastActive, isSideRun: true }) as Session
  const main = (id: string, lastActive: number): Session => ({ id, lastActive, isSideRun: false }) as Session
  it('keeps the older real session as the head over a newer side run', () => {
    expect(roleHeadIds([main('m', 1), side('p', 9)], () => 'main')).toEqual(['m'])
  })
  it('uses a side run when it is alone in its role', () => {
    expect(roleHeadIds([side('p', 9)], () => 'main')).toEqual(['p'])
  })
})

describe('roleHeadIds', () => {
  it('returns the newest session id of each role', () => {
    const list = [make({ id: 'm1', name: 'K a', lastActive: 100 }), make({ id: 'm2', name: 'K b', lastActive: 300 }), make({ id: 'c1', name: 'K-cr', lastActive: 200 })]
    expect(roleHeadIds(list, roleOf).sort()).toEqual(['c1', 'm2'])
  })

  it('excludes superseded sessions', () => {
    const list = [make({ id: 'm1', name: 'K a', lastActive: 100 }), make({ id: 'm2', name: 'K b', lastActive: 300, continuedAs: 'm3' }), make({ id: 'm3', name: 'K c', lastActive: 50 })]
    expect(roleHeadIds(list, roleOf)).toEqual(['m1'])
  })
})

describe('isSuperseded', () => {
  it('does not treat a missing follow target as superseded', () => {
    expect(isSuperseded(sessions, sessions[3])).toBe(false)
    expect(isSuperseded(sessions, sessions[0])).toBe(true)
  })
})

describe('followIds', () => {
  it('maps a tab list without duplicates', () => {
    expect(followIds(sessions, ['a', 'b', 'c'])).toEqual(['b', 'c'])
    expect(followIds(sessions, ['c', 'a'])).toEqual(['c', 'b'])
  })
})
