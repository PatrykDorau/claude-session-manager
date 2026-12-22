import type { Session } from '../../types'

export type NeedsMeKind = 'waiting' | 'turn'

export interface NeedsMeEntry {
  session: Session
  kind: NeedsMeKind
  since: number
}

export const needsMeEntries = (
  sessions: Session[],
  isUnseenTurn: (s: Session) => boolean,
  waitingSince: Record<string, number>,
  turnEndedAt: Record<string, number>,
  now: number
): NeedsMeEntry[] => {
  const entryOf = (s: Session): NeedsMeEntry | null => {
    if (!s.isLive) return null
    if (s.status === 'waiting')
      return { session: s, kind: 'waiting', since: waitingSince[s.id] ?? now }
    if (isUnseenTurn(s))
      return { session: s, kind: 'turn', since: turnEndedAt[s.id] ?? s.lastActive }
    return null
  }
  const isEntry = (e: NeedsMeEntry | null): e is NeedsMeEntry => e !== null
  const kindRank = (e: NeedsMeEntry): number => (e.kind === 'waiting' ? 0 : 1)
  const byKindThenSince = (a: NeedsMeEntry, b: NeedsMeEntry): number =>
    kindRank(a) - kindRank(b) || a.since - b.since
  return sessions.map(entryOf).filter(isEntry).sort(byKindThenSince)
}
