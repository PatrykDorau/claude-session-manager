export const HOST_IDLE_MS = 60 * 60_000
export const CHROME_INPUT_MS = 2 * 60_000

export interface ChromePage {
  isFocused: boolean
  lastInputAt: number | null
}

export const isChromeInUse = (pages: ChromePage[], now: number): boolean => {
  const isPageInUse = (p: ChromePage): boolean =>
    p.isFocused || (p.lastInputAt !== null && now - p.lastInputAt < CHROME_INPUT_MS)
  return pages.some(isPageInUse)
}

export const idleHosts = (
  openKeys: string[],
  liveTickets: Set<string>,
  idleSince: Record<string, number>,
  now: number
): { toClose: string[]; idleSince: Record<string, number> } => {
  const toClose: string[] = []
  const next: Record<string, number> = {}
  for (const key of openKeys) {
    if (liveTickets.has(key)) continue
    const since = idleSince[key] ?? now
    if (now - since >= HOST_IDLE_MS) toClose.push(key)
    else next[key] = since
  }
  return { toClose, idleSince: next }
}
