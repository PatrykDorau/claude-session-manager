import type { Session } from '../../types'

export const followId = (sessions: Session[], id: string | null): string | null => {
  if (id === null) return null
  const visited = new Set([id])
  let current = id
  for (;;) {
    const next = sessions.find((s) => s.id === current)?.continuedAs
    if (!next || visited.has(next) || !sessions.some((s) => s.id === next)) return current
    visited.add(next)
    current = next
  }
}

export const isSuperseded = (sessions: Session[], s: Session): boolean =>
  !!s.continuedAs && sessions.some((other) => other.id === s.continuedAs)

export const roleHeadIds = (sessions: Session[], roleOf: (s: Session) => string): string[] => {
  const newestPerRole = new Map<string, Session>()
  for (const s of sessions) {
    if (isSuperseded(sessions, s)) continue
    const role = roleOf(s)
    const best = newestPerRole.get(role)
    if (!best || s.lastActive > best.lastActive) newestPerRole.set(role, s)
  }
  return [...newestPerRole.values()].map((s) => s.id)
}

export const barTabs = (sessions: Session[], openedIds: string[], roleOf: (s: Session) => string): Session[] => {
  const headIds = roleHeadIds(sessions, roleOf)
  return sessions
    .filter((s) => openedIds.includes(s.id) || headIds.includes(s.id) || (s.isLive && !isSuperseded(sessions, s)))
    .sort((a, b) => b.lastActive - a.lastActive)
}

export const followIds = (sessions: Session[], ids: string[]): string[] => [...new Set(ids.map((id) => followId(sessions, id) as string))]
