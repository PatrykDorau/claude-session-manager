export const TERMINAL_IDLE_MS = 3 * 3_600_000
export const MAX_OPEN_TERMINALS = 8
export const RECENT_USE_MS = 5 * 60_000

export const staleTerminals = (ids: string[], lastUseAt: (id: string) => number | null, now: number): string[] => {
  const usedAt = (id: string): number => lastUseAt(id) ?? now
  const isStale = (id: string): boolean => now - usedAt(id) > TERMINAL_IDLE_MS
  const isKept = (id: string): boolean => !isStale(id)
  const stale = ids.filter(isStale)
  const kept = ids.filter(isKept)
  const extra = kept.length - MAX_OPEN_TERMINALS
  if (extra <= 0) return stale
  const isIdle = (id: string): boolean => now - usedAt(id) > RECENT_USE_MS
  const byOldest = (a: string, b: string): number => usedAt(a) - usedAt(b)
  return [...stale, ...kept.filter(isIdle).sort(byOldest).slice(0, extra)]
}
