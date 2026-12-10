export type NavEntry = { kind: 'ticket' | 'mr'; key: string }

const MAX_ENTRIES = 50

export const pushEntry = (history: NavEntry[], entry: NavEntry): NavEntry[] => {
  const last = history[history.length - 1]
  if (last && last.kind === entry.kind && last.key === entry.key) return history
  return [...history, entry].slice(-MAX_ENTRIES)
}

export const popEntry = (
  history: NavEntry[],
  isAlive: (e: NavEntry) => boolean,
  isOnCurrent = true
): { entry: NavEntry | null; history: NavEntry[] } => {
  const rest = isOnCurrent ? history.slice(0, -1) : history
  let end = rest.length
  while (end > 0 && !isAlive(rest[end - 1])) end--
  if (end === 0) return { entry: null, history }
  const kept = rest.slice(0, end)
  return { entry: kept[kept.length - 1], history: kept }
}

export const isEditableTarget = (
  target: { tagName?: string; isContentEditable?: boolean } | null
): boolean =>
  !!target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName ?? '') || target.isContentEditable === true)

export const isBackKey = (
  e: { key: string; altKey: boolean; ctrlKey: boolean; shiftKey: boolean; metaKey: boolean },
  isTerminalFocused: boolean
): boolean =>
  e.key === 'ArrowLeft' && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && !isTerminalFocused
