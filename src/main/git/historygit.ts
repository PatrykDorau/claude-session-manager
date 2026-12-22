import { statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { runGit } from '../core/processes'
import {
  HISTORY_LIMIT,
  LOG_FORMAT,
  MAIN_LINES,
  classifyQuery,
  isMergeCommit,
  logArgs,
  matchesTicketKey,
  mergeHits,
  newestRelease,
  parseAuthors,
  parseLog,
  sinceArg,
  type CommitHit,
  type HistoryQuery,
  type HistorySince,
  type QueryKind
} from './history'

export interface RepoInfo {
  path: string
  name: string
}

export interface SearchResult {
  hits: CommitHit[]
  isTruncated: boolean
  kind: QueryKind
}

export type LineState = 'yes' | 'copy' | 'no'

export interface LineContainment {
  ref: string
  label: string
  state: LineState
  copySha: string | null
}

export interface TicketRepoSummary {
  repo: string
  repoName: string
  key: string
  count: number
  lines: { label: string; contained: number }[]
}

export interface Freshness {
  repo: string
  fetchedAt: number | null
  error: string | null
  isFetching: boolean
}

export const FETCH_STALE_MS = 15 * 60 * 1000

const CONCURRENCY = 4
const FETCH_ENV = { GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' }

const containmentCache = new Map<string, LineContainment>()
const fetchedAtByRepo = new Map<string, number>()
const fetchErrorByRepo = new Map<string, string | null>()
const fetchingByRepo = new Map<string, Promise<void>>()

const normalizePath = (p: string): string => resolve(p).toLowerCase()

const mapLimited = async <T, R>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<R>
): Promise<R[]> => {
  const results: R[] = new Array(items.length)
  let next = 0
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const at = next
      next += 1
      results[at] = await run(items[at])
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker)
  await Promise.all(workers)
  return results
}

const repoIdentity = async (root: string): Promise<RepoInfo | null> => {
  const res = await runGit(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'])
  const commonDir = res.out.trim()
  if (!res.isOk || !commonDir) return null
  const path = resolve(dirname(resolve(commonDir)))
  return { path, name: basename(path) }
}

export const repoIdentities = async (roots: string[]): Promise<RepoInfo[]> => {
  const found = await mapLimited(roots, CONCURRENCY, repoIdentity)
  const seen = new Set<string>()
  const repos: RepoInfo[] = []
  for (const repo of found) {
    if (!repo) continue
    const key = normalizePath(repo.path)
    if (seen.has(key)) continue
    seen.add(key)
    repos.push(repo)
  }
  return repos
}

const resolveCommit = async (cwd: string, rev: string): Promise<string | null> => {
  const res = await runGit(cwd, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`])
  return res.isOk && res.out.trim() ? res.out.trim() : null
}

const hashHits = async (repo: RepoInfo, hash: string): Promise<CommitHit[]> => {
  const sha = await resolveCommit(repo.path, hash)
  if (!sha) return []
  const res = await runGit(repo.path, ['log', '-1', `--format=${LOG_FORMAT}`, sha])
  return res.isOk ? parseLog(res.out, repo.path, repo.name) : []
}

const logHits = async (
  repo: RepoInfo,
  query: HistoryQuery,
  kind: QueryKind
): Promise<CommitHit[]> => {
  const res = await runGit(repo.path, logArgs(query, kind))
  if (!res.isOk) return []
  const hits = parseLog(res.out, repo.path, repo.name)
  if (kind !== 'ticket') return hits
  const key = query.text.trim()
  const isTicketHit = (hit: CommitHit): boolean => matchesTicketKey(hit.subject, key)
  return hits.filter(isTicketHit)
}

const isInScope = (repo: RepoInfo, scope: string | null): boolean =>
  scope === null || normalizePath(repo.path) === normalizePath(scope)

export const searchCommits = async (
  repos: RepoInfo[],
  query: HistoryQuery
): Promise<SearchResult> => {
  const isScoped = (repo: RepoInfo): boolean => isInScope(repo, query.repo)
  const scoped = repos.filter(isScoped)
  const kind = classifyQuery(query.text)
  if (kind === 'hash') {
    const hash = query.text.trim()
    const findHash = (repo: RepoInfo): Promise<CommitHit[]> => hashHits(repo, hash)
    const perRepo = await mapLimited(scoped, CONCURRENCY, findHash)
    const merged = mergeHits(perRepo, HISTORY_LIMIT)
    if (merged.hits.length > 0) return { ...merged, kind }
  }
  const logKind = kind === 'hash' ? 'text' : kind
  const searchRepo = (repo: RepoInfo): Promise<CommitHit[]> => logHits(repo, query, logKind)
  const perRepo = await mapLimited(scoped, CONCURRENCY, searchRepo)
  return { ...mergeHits(perRepo, HISTORY_LIMIT), kind: logKind }
}

export const listAuthors = async (
  repos: RepoInfo[],
  since: HistorySince
): Promise<{ name: string; email: string }[]> => {
  const sinceValue = sinceArg(since)
  const args = [
    'log',
    '--all',
    '--format=%an%x1f%ae',
    ...(sinceValue ? [`--since=${sinceValue}`] : [])
  ]
  const readAuthors = async (repo: RepoInfo): Promise<string> => {
    const res = await runGit(repo.path, args)
    return res.isOk ? res.out : ''
  }
  const outputs = await mapLimited(repos, CONCURRENCY, readAuthors)
  const own =
    repos.length > 0 ? (await runGit(repos[0].path, ['config', 'user.email'])).out.trim() : ''
  return parseAuthors(outputs.join('\n'), own || null)
}

export const commitBody = async (cwd: string, sha: string): Promise<string> => {
  const res = await runGit(cwd, ['log', '-1', '--format=%b', sha])
  return res.isOk ? res.out.trimEnd() : ''
}

export const mainLines = async (cwd: string): Promise<string[]> => {
  const isPresent = async (ref: string): Promise<boolean> =>
    (await runGit(cwd, ['rev-parse', '--verify', '--quiet', ref])).isOk
  const present = await Promise.all(MAIN_LINES.map(isPresent))
  const isPresentAt = (_ref: string, at: number): boolean => present[at]
  const lines = MAIN_LINES.filter(isPresentAt)
  const releases = await runGit(cwd, [
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname:short)',
    'refs/remotes/origin/release/'
  ])
  const release = releases.isOk ? newestRelease(releases.out) : null
  return release ? [...lines, release] : lines
}

const copyByTrailer = async (cwd: string, sha: string, ref: string): Promise<string | null> => {
  const authored = await runGit(cwd, ['log', '-1', '--format=%aI', sha])
  if (!authored.isOk) return null
  const res = await runGit(cwd, [
    'log',
    ref,
    `--since=${authored.out.trim()}`,
    '-F',
    `--grep=cherry picked from commit ${sha}`,
    '--format=%H',
    '-1'
  ])
  return res.isOk && res.out.trim() ? res.out.trim() : null
}

const isCopyByPatch = async (cwd: string, sha: string, ref: string): Promise<boolean> => {
  const parent = await resolveCommit(cwd, `${sha}^`)
  if (!parent) return false
  const res = await runGit(cwd, ['cherry', ref, sha, parent])
  const isEquivalent = (line: string): boolean => line.startsWith('-')
  return res.isOk && res.out.split(/\r?\n/).some(isEquivalent)
}

const lineState = async (
  cwd: string,
  sha: string,
  ref: string,
  isDeep: boolean
): Promise<{ state: LineState; copySha: string | null }> => {
  if ((await runGit(cwd, ['merge-base', '--is-ancestor', sha, ref])).isOk)
    return { state: 'yes', copySha: null }
  if (!isDeep) return { state: 'no', copySha: null }
  const copySha = await copyByTrailer(cwd, sha, ref)
  if (copySha) return { state: 'copy', copySha }
  if (await isCopyByPatch(cwd, sha, ref)) return { state: 'copy', copySha: null }
  return { state: 'no', copySha: null }
}

export const containment = async (
  cwd: string,
  sha: string,
  isDeep: boolean
): Promise<LineContainment[]> => {
  const fullSha = await resolveCommit(cwd, sha)
  if (!fullSha) return []
  const refs = await mainLines(cwd)
  const containedIn = async (ref: string): Promise<LineContainment> => {
    const tip = await resolveCommit(cwd, ref)
    const key = `${cwd}|${fullSha}|${ref}|${tip}|${isDeep}`
    const cached = containmentCache.get(key)
    if (cached) return cached
    const { state, copySha } = await lineState(cwd, fullSha, ref, isDeep)
    const line: LineContainment = { ref, label: ref.replace(/^origin\//, ''), state, copySha }
    containmentCache.set(key, line)
    return line
  }
  return Promise.all(refs.map(containedIn))
}

const repoSummary = async (
  repo: RepoInfo,
  hits: CommitHit[],
  key: string
): Promise<TicketRepoSummary | null> => {
  const isOwnCommit = (hit: CommitHit): boolean =>
    normalizePath(hit.repo) === normalizePath(repo.path) && !isMergeCommit(hit)
  const own = hits.filter(isOwnCommit)
  if (own.length === 0) return null
  const deepContainment = (hit: CommitHit): Promise<LineContainment[]> =>
    containment(repo.path, hit.sha, true)
  const perHit = await mapLimited(own, CONCURRENCY, deepContainment)
  const logical = new Map<string, LineContainment[][]>()
  const groupCopies = (hit: CommitHit, at: number): void => {
    const id = `${hit.email.toLowerCase()}\x00${hit.authoredAt}\x00${hit.subject}`
    logical.set(id, [...(logical.get(id) ?? []), perHit[at]])
  }
  own.forEach(groupCopies)
  const refs = await mainLines(repo.path)
  const toLine = (ref: string): { label: string; contained: number } => {
    const isRef = (line: LineContainment): boolean => line.ref === ref
    const isContained = (lines: LineContainment[]): boolean => {
      const state = lines.find(isRef)?.state
      return state === 'yes' || state === 'copy'
    }
    const isAnyCopyContained = (copies: LineContainment[][]): boolean => copies.some(isContained)
    const contained = [...logical.values()].filter(isAnyCopyContained).length
    return { label: ref.replace(/^origin\//, ''), contained }
  }
  return { repo: repo.path, repoName: repo.name, key, count: logical.size, lines: refs.map(toLine) }
}

export const ticketSummaries = async (
  repos: RepoInfo[],
  hits: CommitHit[],
  key: string
): Promise<TicketRepoSummary[]> => {
  const ticketKey = key.trim().toUpperCase()
  const summarize = (repo: RepoInfo): Promise<TicketRepoSummary | null> =>
    repoSummary(repo, hits, ticketKey)
  const summaries = await mapLimited(repos, CONCURRENCY, summarize)
  const isSummary = (summary: TicketRepoSummary | null): summary is TicketRepoSummary =>
    summary !== null
  return summaries.filter(isSummary)
}

const fetchHeadTime = (repoPath: string): number | null => {
  try {
    return statSync(join(repoPath, '.git', 'FETCH_HEAD')).mtimeMs
  } catch {
    return null
  }
}

export const freshness = (repos: RepoInfo[]): Freshness[] => {
  const toFreshness = (repo: RepoInfo): Freshness => {
    const key = normalizePath(repo.path)
    return {
      repo: repo.path,
      fetchedAt: fetchedAtByRepo.get(key) ?? fetchHeadTime(repo.path),
      error: fetchErrorByRepo.get(key) ?? null,
      isFetching: fetchingByRepo.has(key)
    }
  }
  return repos.map(toFreshness)
}

const runFetch = async (repo: RepoInfo, key: string): Promise<void> => {
  const res = await runGit(repo.path, ['fetch', '--all', '--prune', '--quiet'], FETCH_ENV)
  if (res.isOk) {
    fetchedAtByRepo.set(key, Date.now())
    fetchErrorByRepo.set(key, null)
    return
  }
  fetchErrorByRepo.set(key, res.err.split(/\r?\n/)[0] || 'git fetch failed')
}

export const fetchRepos = async (repos: RepoInfo[], isForced: boolean): Promise<Freshness[]> => {
  const fetchOne = (repo: RepoInfo): Promise<void> => {
    const key = normalizePath(repo.path)
    const running = fetchingByRepo.get(key)
    if (running) return running
    const fetchedAt = freshness([repo])[0].fetchedAt
    const isFresh = fetchedAt !== null && Date.now() - fetchedAt < FETCH_STALE_MS
    if (isFresh && !isForced) return Promise.resolve()
    const release = (): void => {
      fetchingByRepo.delete(key)
    }
    const run = runFetch(repo, key).finally(release)
    fetchingByRepo.set(key, run)
    return run
  }
  await mapLimited(repos, CONCURRENCY, fetchOne)
  return freshness(repos)
}
