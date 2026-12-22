import type { Freshness, LineContainment, LineState, TicketRepoSummary } from '../../types'

export const SEARCH_DEBOUNCE_MS = 300

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const TICKET_IN_TEXT = /(?<![A-Za-z0-9])[A-Z][A-Z0-9]+-\d+(?!\d)/

const ageText = (ms: number): string => {
  if (ms < MINUTE_MS) return 'just now'
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)} min ago`
  if (ms < DAY_MS) return `${Math.floor(ms / HOUR_MS)} h ago`
  return `${Math.floor(ms / DAY_MS)} d ago`
}

export const fetchedLabel = (freshness: Freshness[], now: number): string => {
  const isFetching = (item: Freshness): boolean => item.isFetching
  if (freshness.some(isFetching)) return 'fetching…'
  const toTime = (item: Freshness): number | null => item.fetchedAt
  const isTime = (time: number | null): time is number => time !== null
  const times = freshness.map(toTime).filter(isTime)
  if (times.length === 0) return 'never fetched'
  return `fetched ${ageText(Math.max(0, now - Math.min(...times)))}`
}

export const isFetchChanged = (before: Freshness[], after: Freshness[]): boolean => {
  const toEntry = (item: Freshness): [string, number | null] => [item.repo, item.fetchedAt]
  const previous = new Map(before.map(toEntry))
  const isChanged = (item: Freshness): boolean =>
    !previous.has(item.repo) || previous.get(item.repo) !== item.fetchedAt
  return after.some(isChanged)
}

export const lineChip = (
  line: LineContainment
): { text: string; title: string; state: LineState } => {
  if (line.state === 'yes') return { text: `${line.label} ✓`, title: '', state: 'yes' }
  if (line.state === 'no') return { text: `${line.label} ✗`, title: '', state: 'no' }
  const title = line.copySha ? `cherry-picked as ${line.copySha.slice(0, 7)}` : 'equivalent patch'
  return { text: `${line.label} ✓cp`, title, state: 'copy' }
}

export const summaryLabel = (s: TicketRepoSummary): string => {
  const head = `${s.repoName} — ${s.key}: ${s.count} ${s.count === 1 ? 'commit' : 'commits'}`
  const toPart = (line: { label: string; contained: number }): string => {
    if (line.contained >= s.count) return `${line.label} ✓`
    if (line.contained === 0) return `${line.label} ✗`
    return `${line.label} ${line.contained}/${s.count}`
  }
  return s.lines.length === 0 ? head : `${head} · ${s.lines.map(toPart).join(' ')}`
}

export const shortDate = (ms: number): string => {
  const date = new Date(ms)
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${month}-${day}`
}

export const ticketKeyOf = (subject: string): string | null =>
  TICKET_IN_TEXT.exec(subject)?.[0] ?? null
