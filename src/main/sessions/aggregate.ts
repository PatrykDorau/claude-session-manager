import type { Session, Stage } from '../../renderer/src/types'
import { findTicket } from '../tasks/ticket'
import { deriveStatus } from './status'
import { normalizePath } from '../core/lock'

export interface RawSession {
  id: string
  cwd: string | null
  gitBranch: string | null
  firstPrompt: string | null
  mtimeMs: number
  needsInput: boolean
  needsInputMtimeMs?: number | null
  active: boolean
  done: boolean
  pendingToolUse: boolean
  model: string | null
  contextTokens: number | null
  stages?: Stage[]
  title?: string | null
  isClearStart?: boolean
  bornAtMs?: number
}

function projectName(cwd: string | null): string {
  if (!cwd) return 'unknown'
  const parts = cwd.replace(/\\/g, '/').replace(/\/+$/, '').split('/')
  return parts[parts.length - 1] || 'unknown'
}

const STATUS_RANK: Record<string, number> = { waiting: 0, working: 1, idle: 2, closed: 3 }

export function computeOpen(
  prev: Record<string, string>,
  raw: { id: string; cwd: string | null; mtimeMs: number }[],
  runningIds: string[],
  lockedFolders: string[]
): Record<string, string> {
  const locked = new Set(lockedFolders.map(normalizePath))
  const folderOf = (cwd: string | null): string => (cwd ? normalizePath(cwd) : '')
  const next: Record<string, string> = {}

  for (const [id, folder] of Object.entries(prev)) {
    if (locked.has(folder)) next[id] = folder
  }

  const byId = new Map(raw.map((r) => [r.id, r]))
  for (const id of runningIds) {
    const r = byId.get(id)
    if (!r) continue
    const f = folderOf(r.cwd)
    if (locked.has(f)) next[id] = f
  }

  const newest = new Map<string, { id: string; mtimeMs: number }>()
  for (const r of raw) {
    const f = folderOf(r.cwd)
    if (!locked.has(f)) continue
    const cur = newest.get(f)
    if (!cur || r.mtimeMs > cur.mtimeMs) newest.set(f, { id: r.id, mtimeMs: r.mtimeMs })
  }
  for (const [f, { id }] of newest) next[id] = f

  return next
}

export const parseClearLink = (text: string): [string, string] | null => {
  try {
    const state = JSON.parse(text) as { sessionId?: unknown; resumeSessionId?: unknown }
    const { sessionId, resumeSessionId } = state
    if (typeof sessionId !== 'string' || typeof resumeSessionId !== 'string' || sessionId === resumeSessionId) return null
    return [resumeSessionId, sessionId]
  } catch {
    return null
  }
}

const CLEAR_GAP_MS = 10000

export const followClears =(raw: RawSession[], cleared: Map<string, string>, jobDirs: Set<string>): Map<string, string> => {
  const byId = new Map(raw.map((r) => [r.id, r]))
  const jobs = new Set(cleared.values())
  const isUnlinkedJob = (r: RawSession): boolean => jobDirs.has(r.id.slice(0, 8)) && !jobs.has(r.id) && !cleared.has(r.id)
  const ownLinks = raw.filter(isUnlinkedJob).map((r): [string, string] => [r.id, r.id])
  const linked = new Set(cleared.keys())
  const isSuccessor = (old: RawSession, r: RawSession): boolean =>
    !!r.isClearStart &&
    !linked.has(r.id) &&
    !jobs.has(r.id) &&
    r.cwd === old.cwd &&
    !!r.title &&
    r.title === old.title &&
    (r.bornAtMs ?? 0) > (old.bornAtMs ?? 0) &&
    Math.abs((r.bornAtMs ?? 0) - old.mtimeMs) <= CLEAR_GAP_MS
  const successorOf = (old: RawSession): RawSession | undefined =>
    raw.filter((r) => isSuccessor(old, r)).sort((a, b) => (b.bornAtMs ?? 0) - (a.bornAtMs ?? 0))[0]
  const follow = ([from, job]: [string, string]): [string, string] => {
    const old = byId.get(from)
    return [(old && successorOf(old)?.id) || from, job]
  }
  const isLink = ([from, job]: [string, string]): boolean => from !== job
  return new Map([...cleared, ...ownLinks].map(follow).filter(isLink))
}

export const currentTranscriptId =(id: string, cleared: Map<string, string>): string =>
  [...cleared].find(([, job]) => job === id)?.[0] ?? id

export const mergeClearedSessions = (raw: RawSession[], cleared: Map<string, string>): RawSession[] => {
  const byId = new Map(raw.map((r) => [r.id, r]))
  return raw.flatMap((r) => {
    const jobId = cleared.get(r.id)
    if (jobId) return byId.has(jobId) ? [] : [{ ...r, id: jobId }]
    const newId = [...cleared].find(([, job]) => job === r.id)?.[0]
    const next = newId ? byId.get(newId) : undefined
    if (!next) return [r]
    return [{ ...next, id: r.id, firstPrompt: r.firstPrompt ?? next.firstPrompt, stages: [...new Set([...(r.stages ?? []), ...(next.stages ?? [])])] }]
  })
}

export const markMissingFolders = (sessions: Session[], isFolder: (path: string) => boolean): Session[] => {
  const isMissingByPath = new Map<string, boolean>()
  const isMissing = (path: string): boolean => {
    if (!path) return false
    if (!isMissingByPath.has(path)) isMissingByPath.set(path, !isFolder(path))
    return isMissingByPath.get(path) === true
  }
  const withMissingFlag = (s: Session): Session => ({ ...s, isFolderMissing: isMissing(s.projectPath) })
  return sessions.map(withMissingFlag)
}

export function buildSessions(
  raw: RawSession[],
  openIds: string[],
  nowMs: number,
  workingWindowMs = 8000,
  prefixes: string[] = []
): Session[] {
  const openSet = new Set(openIds)

  const sessions = raw.map<Session>((r) => {
    const isLive = openSet.has(r.id)
    return {
      id: r.id,
      projectPath: r.cwd ?? '',
      projectName: projectName(r.cwd),
      gitBranch: r.gitBranch,
      ticket: findTicket(r.firstPrompt, prefixes),
      firstPrompt: r.firstPrompt,
      lastActive: r.mtimeMs,
      isLive,
      status: deriveStatus({
        isLive,
        needsInput: r.needsInput,
        active: r.active,
        done: r.done,
        pendingToolUse: r.pendingToolUse,
        mtimeMs: r.mtimeMs,
        nowMs,
        workingWindowMs
      }),
      watched: false,
      name: r.title ?? null,
      model: r.model,
      contextTokens: r.contextTokens,
      dirty: false,
      stages: r.stages ?? [],
      isFolderMissing: false,
      isSideRun: false
    }
  })

  return sessions.sort((a, b) => {
    const r = STATUS_RANK[a.status] - STATUS_RANK[b.status]
    return r !== 0 ? r : b.lastActive - a.lastActive
  })
}
