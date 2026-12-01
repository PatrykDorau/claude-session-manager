import { describe, it, expect, vi } from 'vitest'
import { buildSessions, computeOpen, markMissingFolders, mergeClearedSessions, parseClearLink, type RawSession } from '../src/main/aggregate'

const now = 1_000_000

describe('computeOpen', () => {
  const raw = [
    { id: 'old', cwd: 'C:\\x\\krs', mtimeMs: 100 },
    { id: 'new', cwd: 'C:\\x\\krs', mtimeMs: 200 },
    { id: 'web', cwd: 'C:\\x\\web', mtimeMs: 50 }
  ]

  it('marks the newest session of each locked folder as open', () => {
    const out = computeOpen({}, raw, [], ['C:\\x\\krs'])
    expect(out).toEqual({ new: 'c:/x/krs' })
  })
  it('also adds a running --resume id in a locked folder (multiple sessions per window)', () => {
    const out = computeOpen({}, raw, ['old'], ['C:\\x\\krs'])
    expect(out).toEqual({ old: 'c:/x/krs', new: 'c:/x/krs' })
  })
  it('ignores sessions whose folder is not locked', () => {
    expect(computeOpen({}, raw, ['web'], ['C:\\x\\krs'])).toEqual({ new: 'c:/x/krs' })
  })
  it('keeps a previously open id while its folder stays locked', () => {
    const out = computeOpen({ old: 'c:/x/krs' }, raw, [], ['c:/x/krs'])
    expect(out.old).toBe('c:/x/krs')
  })
  it('drops everything once the folder is no longer locked', () => {
    const out = computeOpen({ old: 'c:/x/krs' }, raw, ['new'], ['c:/x/web'])
    expect(out).toEqual({ web: 'c:/x/web' })
  })
})

describe('markMissingFolders', () => {
  const rawIn = (id: string, cwd: string | null): RawSession => ({ id, cwd, gitBranch: null, firstPrompt: null, mtimeMs: now, needsInput: false, active: false, done: false, pendingToolUse: false, model: null, contextTokens: null })

  it('marks sessions whose folder does not exist and checks each folder once', () => {
    const sessions = buildSessions([rawIn('a', 'C:/gone'), rawIn('b', 'C:/gone'), rawIn('c', 'C:/here'), rawIn('d', null)], [], now)
    const isFolder = vi.fn((path: string) => path === 'C:/here')
    const out = markMissingFolders(sessions, isFolder)
    const missingById = Object.fromEntries(out.map((s) => [s.id, s.isFolderMissing]))
    expect(missingById).toEqual({ a: true, b: true, c: false, d: false })
    expect(isFolder).toHaveBeenCalledTimes(2)
  })
})

describe('buildSessions', () => {
  it('marks a session live (open) and working when its id is open and recent', () => {
    const out = buildSessions(
      [{ id: 'a', cwd: 'C:\\X\\krs', gitBranch: null, firstPrompt: null, mtimeMs: now - 1000, needsInput: false, active: false, done: false, pendingToolUse: false, model: null, contextTokens: null }],
      ['a'],
      now
    )
    expect(out[0].isLive).toBe(true)
    expect(out[0].status).toBe('working')
  })

  it('is closed when not open', () => {
    const out = buildSessions(
      [{ id: 'a', cwd: 'C:\\X\\krs', gitBranch: null, firstPrompt: null, mtimeMs: now, needsInput: true, active: false, done: false, pendingToolUse: false, model: null, contextTokens: null }],
      [],
      now
    )
    expect(out[0].isLive).toBe(false)
    expect(out[0].status).toBe('closed')
  })

  it('is idle when open and quiet, nothing pending', () => {
    const out = buildSessions(
      [{ id: 'a', cwd: 'C:\\X\\krs', gitBranch: null, firstPrompt: null, mtimeMs: now - 600_000, needsInput: false, active: false, done: false, pendingToolUse: false, model: null, contextTokens: null }],
      ['a'],
      now
    )
    expect(out[0].status).toBe('idle')
  })

  it('is waiting when open, stalled, and a tool use is pending', () => {
    const out = buildSessions(
      [{ id: 'a', cwd: 'C:\\X\\krs', gitBranch: null, firstPrompt: null, mtimeMs: now - 60_000, needsInput: true, active: false, done: false, pendingToolUse: false, model: null, contextTokens: null }],
      ['a'],
      now
    )
    expect(out[0].status).toBe('waiting')
  })

  it('derives ticket, projectName, lastActive, and defaults watched/name', () => {
    const [s] = buildSessions(
      [{ id: 'a', cwd: 'C:\\X\\krs-fo-web', gitBranch: 'feat/SOFKAN-9-z', firstPrompt: 'hi SOFKAN-9', mtimeMs: now, needsInput: false, active: false, done: false, pendingToolUse: false, model: null, contextTokens: null }],
      [],
      now
    )
    expect(s.ticket).toBe('SOFKAN-9')
    expect(s.projectName).toBe('krs-fo-web')
    expect(s.lastActive).toBe(now)
    expect(s.watched).toBe(false)
    expect(s.name).toBe(null)
  })

  it('sorts working before waiting before idle, then by recency', () => {
    const out = buildSessions(
      [
        { id: 'idleNew', cwd: 'C:\\X\\a', gitBranch: null, firstPrompt: null, mtimeMs: now, needsInput: false, active: false, done: false, pendingToolUse: false, model: null, contextTokens: null },
        { id: 'openWaiting', cwd: 'C:\\X\\krs', gitBranch: null, firstPrompt: null, mtimeMs: now - 60_000, needsInput: true, active: false, done: false, pendingToolUse: false, model: null, contextTokens: null }
      ],
      ['openWaiting'],
      now
    )
    expect(out[0].id).toBe('openWaiting')
    expect(out[1].id).toBe('idleNew')
  })
})

describe('buildSessions ticket resolution', () => {
  const base = {
    mtimeMs: now,
    needsInput: false,
    active: false,
    done: false,
    pendingToolUse: false,
    model: null,
    contextTokens: null
  }

  it('takes the ticket from the first prompt even when the branch names another', () => {
    const [s] = buildSessions(
      [{ id: 'a', cwd: 'C:\r', gitBranch: 'fix/SOFRMPT-3779-x', firstPrompt: 'SOFJJJ-2350 zrób to', ...base }],
      [],
      now
    )
    expect(s.ticket).toBe('SOFJJJ-2350')
  })

  it('has no ticket when the first prompt has no code, regardless of branch', () => {
    const [s] = buildSessions(
      [{ id: 'a', cwd: 'C:\r', gitBranch: 'fix/SOFKAN-1-x', firstPrompt: 'jakie pytanie', ...base }],
      [],
      now
    )
    expect(s.ticket).toBe(null)
  })

  it('honours configured ticket prefixes', () => {
    const [s] = buildSessions(
      [{ id: 'a', cwd: 'C:\r', gitBranch: null, firstPrompt: 'ABC-1 then SOFKAN-7', ...base }],
      [],
      now,
      8000,
      ['SOF']
    )
    expect(s.ticket).toBe('SOFKAN-7')
  })
})

describe('parseClearLink', () => {
  it('links the transcript a background job continues in after /clear to the job session', () => {
    expect(parseClearLink(JSON.stringify({ sessionId: 'job-1', resumeSessionId: 'new-1' }))).toEqual(['new-1', 'job-1'])
  })
  it('ignores jobs that never cleared and broken files', () => {
    expect(parseClearLink(JSON.stringify({ sessionId: 'job-1', resumeSessionId: 'job-1' }))).toBeNull()
    expect(parseClearLink(JSON.stringify({ sessionId: 'job-1' }))).toBeNull()
    expect(parseClearLink('{')).toBeNull()
  })
})

describe('mergeClearedSessions', () => {
  const session = (id: string, over: Partial<RawSession>): RawSession => ({
    id,
    cwd: 'C:\w',
    gitBranch: 'b',
    firstPrompt: null,
    mtimeMs: 0,
    needsInput: false,
    active: false,
    done: false,
    pendingToolUse: false,
    model: null,
    contextTokens: null,
    stages: [],
    ...over
  })
  it('shows the cleared transcript under the job session and keeps its first prompt and stages', () => {
    const raw = [
      session('job-1', { firstPrompt: 'T-1 start', contextTokens: 192_000, mtimeMs: 100, stages: ['plan'] }),
      session('new-1', { firstPrompt: 'Przeczytaj', contextTokens: 30_000, mtimeMs: 200, done: true, stages: ['impl'] }),
      session('other', { contextTokens: 5 })
    ]
    const merged = mergeClearedSessions(raw, new Map([['new-1', 'job-1']]))
    expect(merged.map((r) => r.id)).toEqual(['job-1', 'other'])
    expect(merged[0]).toMatchObject({ firstPrompt: 'T-1 start', contextTokens: 30_000, mtimeMs: 200, done: true, stages: ['plan', 'impl'] })
  })
  it('renames the cleared transcript when the job transcript is gone', () => {
    const merged = mergeClearedSessions([session('new-1', { contextTokens: 1 })], new Map([['new-1', 'job-1']]))
    expect(merged.map((r) => r.id)).toEqual(['job-1'])
  })
})
