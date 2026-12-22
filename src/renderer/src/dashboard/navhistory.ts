export type NavEntry = { kind: 'ticket' | 'mr' | 'commit'; key: string }

export const commitKey = (repo: string, sha: string): string => `${repo}@${sha}`

export const parseCommitKey = (key: string): { repo: string; sha: string } | null => {
  const at = key.lastIndexOf('@')
  if (at <= 0 || at === key.length - 1) return null
  return { repo: key.slice(0, at), sha: key.slice(at + 1) }
}

export const entryLabel = (entry: NavEntry): string => {
  if (entry.kind !== 'commit') return entry.key
  const parsed = parseCommitKey(entry.key)
  if (!parsed) return entry.key
  const folder = parsed.repo.split(/[\\/]/).filter(Boolean).pop() ?? parsed.repo
  return `${folder}@${parsed.sha.slice(0, 7)}`
}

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

export const isForwardKey = (
  e: { key: string; altKey: boolean; ctrlKey: boolean; shiftKey: boolean; metaKey: boolean },
  isTerminalFocused: boolean
): boolean =>
  e.key === 'ArrowRight' && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && !isTerminalFocused

export const takeForward = (
  forward: NavEntry[],
  isAlive: (e: NavEntry) => boolean
): { entry: NavEntry | null; forward: NavEntry[] } => {
  let end = forward.length
  while (end > 0 && !isAlive(forward[end - 1])) end--
  if (end === 0) return { entry: null, forward }
  return { entry: forward[end - 1], forward: forward.slice(0, end - 1) }
}

export const recordNav = (
  history: NavEntry[],
  forward: NavEntry[],
  entry: NavEntry
): { history: NavEntry[]; forward: NavEntry[] } => {
  const next = pushEntry(history, entry)
  return { history: next, forward: next === history ? forward : [] }
}
