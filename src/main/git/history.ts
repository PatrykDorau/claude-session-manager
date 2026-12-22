export type HistorySince = '7d' | '30d' | '90d' | '1y' | 'all'

export interface HistoryQuery {
  text: string
  repo: string | null
  author: string | null
  since: HistorySince
}

export type QueryKind = 'ticket' | 'hash' | 'text' | 'empty'

export interface CommitHit {
  repo: string
  repoName: string
  sha: string
  parents: string[]
  author: string
  email: string
  committedAt: number
  authoredAt: number
  subject: string
}

export const HISTORY_LIMIT = 200
export const LOG_FORMAT = '%H%x1f%P%x1f%an%x1f%ae%x1f%ct%x1f%at%x1f%s%x1e'
export const MAIN_LINES = ['origin/develop', 'origin/uat', 'origin/master', 'origin/main']

const TICKET_PATTERN = /^[A-Z][A-Z0-9]+-\d+$/
const HASH_PATTERN = /^[0-9a-f]{7,40}$/i

const SINCE_ARGS: Record<HistorySince, string | null> = {
  '7d': '7.days.ago',
  '30d': '30.days.ago',
  '90d': '90.days.ago',
  '1y': '1.year.ago',
  all: null
}

export const classifyQuery = (text: string): QueryKind => {
  const trimmed = text.trim()
  if (!trimmed) return 'empty'
  if (TICKET_PATTERN.test(trimmed.toUpperCase())) return 'ticket'
  if (HASH_PATTERN.test(trimmed)) return 'hash'
  return 'text'
}

export const sinceArg = (since: HistorySince): string | null => SINCE_ARGS[since]

export const logArgs = (query: HistoryQuery, kind: QueryKind): string[] => {
  const args = ['log', '--all', `--max-count=${HISTORY_LIMIT + 1}`, `--format=${LOG_FORMAT}`]
  if (kind === 'ticket' || kind === 'text' || query.author) args.push('-i')
  if (kind === 'ticket') args.push(`--grep=${query.text.trim().toUpperCase()}([^0-9]|$)`)
  if (kind === 'text') args.push('--fixed-strings', `--grep=${query.text.trim()}`)
  else args.push('--extended-regexp')
  if (query.author) {
    const author =
      kind === 'text' ? query.author : query.author.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    args.push(`--author=${author}`)
  }
  const since = sinceArg(query.since)
  if (since) args.push(`--since=${since}`)
  return args
}

const parseRecord = (record: string, repo: string, repoName: string): CommitHit => {
  const [sha, parents, author, email, committed, authored, subject] = record.split('\x1f')
  return {
    repo,
    repoName,
    sha,
    parents: parents ? parents.split(' ').filter(Boolean) : [],
    author,
    email,
    committedAt: Number(committed) * 1000,
    authoredAt: Number(authored) * 1000,
    subject: subject ?? ''
  }
}

export const parseLog = (out: string, repo: string, repoName: string): CommitHit[] => {
  const toHit = (record: string): CommitHit => parseRecord(record, repo, repoName)
  const stripLead = (record: string): string => record.replace(/^\s+/, '')
  return out.split('\x1e').map(stripLead).filter(Boolean).map(toHit)
}

export const matchesTicketKey = (subjectOrBody: string, key: string): boolean => {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![0-9])`, 'i').test(subjectOrBody)
}

export const mergeHits = (
  perRepo: CommitHit[][],
  limit: number
): { hits: CommitHit[]; isTruncated: boolean } => {
  const seen = new Set<string>()
  const unique: CommitHit[] = []
  for (const hit of perRepo.flat()) {
    const id = `${hit.repo}\x00${hit.sha}`
    if (seen.has(id)) continue
    seen.add(id)
    unique.push(hit)
  }
  const byNewest = (a: CommitHit, b: CommitHit): number => b.committedAt - a.committedAt
  unique.sort(byNewest)
  return { hits: unique.slice(0, limit), isTruncated: unique.length > limit }
}

export const isMergeCommit = (hit: CommitHit): boolean => hit.parents.length > 1

export const newestRelease = (forEachRefOut: string): string | null => {
  const isFilled = (line: string): boolean => line.trim() !== ''
  const first = forEachRefOut.split(/\r?\n/).find(isFilled)
  return first ? first.trim() : null
}

export const parseAuthors = (
  out: string,
  ownEmail: string | null
): { name: string; email: string }[] => {
  const counts = new Map<string, { name: string; email: string; count: number }>()
  for (const line of out.split(/\r?\n/)) {
    if (!line.trim()) continue
    const [name, email] = line.split('\x1f')
    if (!email) continue
    const key = email.toLowerCase()
    const entry = counts.get(key)
    if (entry) entry.count += 1
    else counts.set(key, { name, email: key, count: 1 })
  }
  const own = ownEmail ? ownEmail.toLowerCase() : null
  const rank = (entry: { email: string; count: number }): number =>
    entry.email === own ? Infinity : entry.count
  const byRank = (
    a: { email: string; count: number },
    b: { email: string; count: number }
  ): number => rank(b) - rank(a)
  const toAuthor = (entry: { name: string; email: string }): { name: string; email: string } => ({
    name: entry.name,
    email: entry.email
  })
  return [...counts.values()].sort(byRank).map(toAuthor)
}
