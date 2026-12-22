import { existsSync, readFileSync, statSync } from 'node:fs'
import { createStampedCache } from '../core/basecache'
import type { BranchChanges, ChangedFile } from '../../renderer/src/types'
import { createHash } from 'node:crypto'
import { runGit } from '../core/processes'
import { isSafeRef, worktreeForBranch, parseStatusPaths, safeRelPath, parseStatus, isNoisePath, parseNameStatus, parseGrep, searchArgs, parseNumstat, parseRawBlobs, type CodeMatch, type LineCounts } from './ide'

export const MAX_FILE_BYTES = 2_000_000
export const MAX_TREE_FILES = 20000

export const ideFiles = async (cwd: string): Promise<string[]> => {
  const res = await runGit(cwd, ['ls-files', '-co', '--exclude-standard'])
  return res.isOk ? res.out.split(/\r?\n/).filter(Boolean).slice(0, MAX_TREE_FILES) : []
}

export const MAX_SEARCH_MATCHES = 300

export const ideSearch = async (cwd: string, query: string, scope: string, isWord: boolean): Promise<CodeMatch[]> => {
  if (!query.trim()) return []
  const res = await runGit(cwd, searchArgs(query, scope, isWord))
  return res.isOk ? parseGrep(res.out, MAX_SEARCH_MATCHES) : []
}

export const ideStatus = async (cwd: string): Promise<ChangedFile[]> => {
  const res = await runGit(cwd, ['status', '--porcelain', '--untracked-files=all'])
  return res.isOk ? parseStatus(res.out) : []
}

export const ideRead = (cwd: string, rel: string): { text: string | null; error: string | null } => {
  const full = safeRelPath(cwd, rel)
  if (!full) return { text: null, error: 'Path outside the worktree' }
  try {
    if (statSync(full).size > MAX_FILE_BYTES) return { text: null, error: 'File is too large to open here' }
    return { text: readFileSync(full, 'utf8'), error: null }
  } catch {
    return { text: '', error: null }
  }
}

export type DiffBase = { base: string; target: string; branch: string }

export const diffBases = createStampedCache<DiffBase>(60000)

export const headStamp = async (cwd: string): Promise<string | null> => {
  const res = await runGit(cwd, ['rev-parse', 'HEAD', 'origin/HEAD', '--abbrev-ref', 'HEAD'])
  if (res.isOk) return res.out.trim() || null
  const local = await runGit(cwd, ['rev-parse', 'HEAD', '--abbrev-ref', 'HEAD'])
  return local.isOk ? local.out.trim() || null : null
}

export const diffBase = (cwd: string): Promise<DiffBase> => {
  const readStamp = (): Promise<string | null> => headStamp(cwd)
  const compute = (): Promise<DiffBase> => computeDiffBase(cwd)
  return diffBases.get(cwd, readStamp, compute)
}

export const computeDiffBase = async (cwd: string): Promise<DiffBase> => {
  const branch = (await runGit(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim()
  const head = await runGit(cwd, ['rev-parse', '--abbrev-ref', 'origin/HEAD'])
  const target = head.isOk && head.out.trim() ? head.out.trim() : 'HEAD'
  const merge = target === 'HEAD' ? null : await runGit(cwd, ['merge-base', 'HEAD', target])
  return { base: merge?.isOk ? merge.out.trim() : 'HEAD', target, branch }
}

export const ideChanges = async (cwd: string): Promise<BranchChanges> => {
  const { base, target, branch } = await diffBase(cwd)
  const [tracked, untracked, status, numstat, headNumstat, head] = await Promise.all([
    runGit(cwd, ['diff', '--name-status', base]),
    runGit(cwd, ['ls-files', '-o', '--exclude-standard']),
    runGit(cwd, ['status', '--porcelain', '--untracked-files=all']),
    runGit(cwd, ['diff', '--numstat', base]),
    runGit(cwd, ['diff', '--numstat', 'HEAD']),
    runGit(cwd, ['rev-parse', 'HEAD'])
  ])
  const counts = parseNumstat(numstat.out)
  const untrackedFiles = untracked.out
    .split(/\r?\n/)
    .filter((path) => path && !isNoisePath(path))
    .map((path) => ({ path, state: 'untracked' as const, ...untrackedCounts(cwd, path), contentId: contentIdOf(cwd, path) }))
  const files = [
    ...parseNameStatus(tracked.out)
      .filter((f) => !isNoisePath(f.path))
      .map((f) => ({ ...f, ...(counts.get(f.path) ?? { added: null, removed: null }), contentId: contentIdOf(cwd, f.path) })),
    ...untrackedFiles
  ]
  const uncommitted = parseStatusPaths(status.out).filter((p) => !isNoisePath(p))
  const uncommittedCounts = Object.fromEntries([
    ...parseNumstat(headNumstat.out),
    ...untrackedFiles.map((f): [string, LineCounts] => [f.path, { added: f.added, removed: f.removed }])
  ])
  return { branch, target: target.replace(/^origin\//, ''), base: base.slice(0, 8), head: head.isOk ? head.out.trim() : undefined, files, folder: cwd, uncommitted, uncommittedCounts }
}

export const contentIdOf = (cwd: string, path: string): string => {
  const full = safeRelPath(cwd, path)
  try {
    if (!full) return 'unknown'
    const info = statSync(full)
    if (info.size > MAX_FILE_BYTES) return `${info.size}:${info.mtimeMs}`
    return createHash('sha1').update(readFileSync(full)).digest('hex')
  } catch {
    return 'gone'
  }
}

export const untrackedCounts = (cwd: string, path: string): LineCounts => {
  const full = safeRelPath(cwd, path)
  try {
    if (!full || statSync(full).size > MAX_FILE_BYTES) return { added: null, removed: 0 }
    const bytes = readFileSync(full)
    if (bytes.subarray(0, 8000).includes(0)) return { added: null, removed: null }
    const text = bytes.toString('utf8')
    return { added: text ? text.split(/\r?\n/).length - (/\r?\n$/.test(text) ? 1 : 0) : 0, removed: 0 }
  } catch {
    return { added: null, removed: 0 }
  }
}

export const refFetchedAt = new Map<string, number>()
export const REF_FETCH_MS = 60000

export const fetchRefs = async (cwd: string, source: string, target: string): Promise<void> => {
  const key = `${cwd}|${source}|${target}`
  if (Date.now() - (refFetchedAt.get(key) ?? 0) < REF_FETCH_MS) return
  refFetchedAt.set(key, Date.now())
  await runGit(cwd, ['fetch', '--quiet', 'origin', source, target])
  refBases.drop(key)
}

export const refBases = createStampedCache<string | null>(REF_FETCH_MS)

export const noStamp = async (): Promise<string> => ''

export const refBase = async (cwd: string, source: string, target: string): Promise<string | null> => {
  const key = `${cwd}|${source}|${target}`
  const compute = (): Promise<string | null> => computeRefBase(cwd, source, target)
  const base = await refBases.get(key, noStamp, compute)
  if (base === null) refBases.drop(key)
  return base
}

export const computeRefBase = async (
  cwd: string,
  source: string,
  target: string
): Promise<string | null> => {
  const merge = await runGit(cwd, ['merge-base', `origin/${target}`, `origin/${source}`])
  return merge.isOk ? merge.out.trim() : null
}

export const ideRefChanges = async (cwd: string, source: string, target: string, isPushedOnly = false): Promise<BranchChanges> => {
  if (isPushedOnly && (!isSafeRef(source) || !isSafeRef(target))) return { branch: source, target, base: '', files: [], isReadOnly: true }
  if (!isPushedOnly) {
    const branch = (await runGit(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])).out.trim()
    if (!isSafeRef(source) || !isSafeRef(target) || branch === source) return ideChanges(cwd)
    const list = await runGit(cwd, ['worktree', 'list', '--porcelain'])
    const local = list.isOk ? worktreeForBranch(list.out, source) : null
    if (local && existsSync(local)) return ideChanges(local.replace(/\//g, '\\'))
  }
  await fetchRefs(cwd, source, target)
  const base = await refBase(cwd, source, target)
  if (!base) return { branch: source, target, base: '', files: [], isReadOnly: true }
  const [diff, numstat, raw] = await Promise.all([
    runGit(cwd, ['diff', '--name-status', base, `origin/${source}`]),
    runGit(cwd, ['diff', '--numstat', base, `origin/${source}`]),
    runGit(cwd, ['diff', '--raw', base, `origin/${source}`])
  ])
  const counts = parseNumstat(numstat.out)
  const blobs = parseRawBlobs(raw.out)
  const files = parseNameStatus(diff.out)
    .filter((f) => !isNoisePath(f.path))
    .map((f) => ({ ...f, ...(counts.get(f.path) ?? { added: null, removed: null }), contentId: blobs.get(f.path) ?? null }))
  return { branch: source, target, base: base.slice(0, 8), files, isReadOnly: true }
}

export const ideReadRef = async (cwd: string, source: string, target: string, rel: string, isBase: boolean): Promise<string | null> => {
  if (!isSafeRef(source) || !isSafeRef(target) || !safeRelPath(cwd, rel)) return null
  const ref = isBase ? await refBase(cwd, source, target) : `origin/${source}`
  if (!ref) return null
  const res = await runGit(cwd, ['show', `${ref}:${rel}`])
  return res.isOk ? res.out : null
}

export const ideRefFiles = async (cwd: string, source: string): Promise<string[]> => {
  if (!isSafeRef(source)) return []
  const res = await runGit(cwd, ['ls-tree', '-r', '--name-only', `origin/${source}`])
  return res.isOk ? res.out.split(/\r?\n/).filter((p) => p && !isNoisePath(p)) : []
}

export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

export const isCommitSha = (sha: string): boolean => /^[0-9a-f]{7,40}$/.test(sha)

export const commitBase = async (cwd: string, sha: string): Promise<string | null> => {
  if (!isCommitSha(sha)) return null
  const commit = await runGit(cwd, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`])
  if (!commit.isOk || !commit.out.trim()) return null
  const parent = await runGit(cwd, ['rev-parse', '--verify', '--quiet', `${sha}^1`])
  return parent.isOk && parent.out.trim() ? parent.out.trim() : EMPTY_TREE
}

export const ideCommitChanges = async (cwd: string, sha: string): Promise<BranchChanges> => {
  const base = await commitBase(cwd, sha)
  if (!base) return { branch: sha.slice(0, 8), target: '', base: '', files: [], isReadOnly: true }
  const [diff, numstat, raw] = await Promise.all([
    runGit(cwd, ['diff', '--name-status', base, sha]),
    runGit(cwd, ['diff', '--numstat', base, sha]),
    runGit(cwd, ['diff', '--raw', base, sha])
  ])
  const counts = parseNumstat(numstat.out)
  const blobs = parseRawBlobs(raw.out)
  const isShown = (f: ChangedFile): boolean => !isNoisePath(f.path)
  const withCounts = (f: ChangedFile): ChangedFile => ({
    ...f,
    ...(counts.get(f.path) ?? { added: null, removed: null }),
    contentId: blobs.get(f.path) ?? null
  })
  const files = parseNameStatus(diff.out).filter(isShown).map(withCounts)
  return {
    branch: sha.slice(0, 8),
    target: base.slice(0, 8),
    base: base.slice(0, 8),
    files,
    isReadOnly: true
  }
}

export const ideReadCommit = async (
  cwd: string,
  sha: string,
  rel: string,
  isBase: boolean
): Promise<string | null> => {
  if (!isCommitSha(sha) || !safeRelPath(cwd, rel)) return null
  const ref = isBase ? await commitBase(cwd, sha) : sha
  if (!ref) return null
  if (ref === EMPTY_TREE) return ''
  const res = await runGit(cwd, ['show', `${ref}:${rel}`])
  return res.isOk ? res.out : null
}

export const ideCommitFiles = async (cwd: string, sha: string): Promise<string[]> => {
  if (!isCommitSha(sha)) return []
  const res = await runGit(cwd, ['ls-tree', '-r', '--name-only', sha])
  const isShown = (p: string): boolean => Boolean(p) && !isNoisePath(p)
  return res.isOk ? res.out.split(/\r?\n/).filter(isShown) : []
}

export const ideReadHead = async (cwd: string, rel: string, isLastCommit = false): Promise<string> => {
  if (!safeRelPath(cwd, rel)) return ''
  const { base } = isLastCommit ? { base: 'HEAD' } : await diffBase(cwd)
  const res = await runGit(cwd, ['show', `${base}:${rel}`])
  return res.isOk ? res.out : ''
}
