import { describe, it, expect } from 'vitest'
import { branchOf, pickRestoreSource, worktreeAddArgs, worktreeRepoRoot } from '../src/main/worktreerestore'

describe('worktreeRepoRoot', () => {
  it('returns the repo for a backslash worktree path', () => {
    expect(worktreeRepoRoot('C:\\Users\\a\\Projekty\\tigo-fo-smarttv\\.claude\\worktrees\\SOFRMPT-3868')).toBe('C:\\Users\\a\\Projekty\\tigo-fo-smarttv')
  })
  it('returns the repo for a forward-slash worktree path with a trailing slash', () => {
    expect(worktreeRepoRoot('C:/Users/a/Projekty/tigo-fo-smarttv/.claude/worktrees/SOFRMPT-3868/')).toBe('C:/Users/a/Projekty/tigo-fo-smarttv')
  })
  it('returns null for a main checkout', () => {
    expect(worktreeRepoRoot('C:/Users/a/Projekty/tigo-fo-smarttv')).toBeNull()
  })
  it('returns null for a folder below a worktree', () => {
    expect(worktreeRepoRoot('C:/r/.claude/worktrees/A/sub')).toBeNull()
  })
})

describe('branchOf', () => {
  it('treats a detached HEAD and an empty name as no branch', () => {
    expect(branchOf('HEAD')).toBeNull()
    expect(branchOf('')).toBeNull()
    expect(branchOf(null)).toBeNull()
  })
  it('keeps a branch name with slashes', () => {
    expect(branchOf('feat/X-1')).toBe('feat/X-1')
  })
})

describe('pickRestoreSource', () => {
  const all = { isLocal: true, isOrigin: true, isDevelop: true }
  it('prefers the local branch', () => {
    expect(pickRestoreSource('feat/X-1', all)).toEqual({ kind: 'local', branch: 'feat/X-1' })
  })
  it('falls back to the origin branch', () => {
    expect(pickRestoreSource('feat/X-1', { ...all, isLocal: false })).toEqual({ kind: 'origin', branch: 'feat/X-1' })
  })
  it('falls back to origin/develop when the branch is gone', () => {
    expect(pickRestoreSource('feat/X-1', { isLocal: false, isOrigin: false, isDevelop: true })).toEqual({ kind: 'develop' })
  })
  it('uses origin/develop when the session has no branch', () => {
    expect(pickRestoreSource(null, all)).toEqual({ kind: 'develop' })
  })
  it('gives none when nothing exists', () => {
    expect(pickRestoreSource(null, { isLocal: false, isOrigin: false, isDevelop: false })).toEqual({ kind: 'none' })
  })
})

describe('worktreeAddArgs', () => {
  it('checks out the local branch', () => {
    expect(worktreeAddArgs('P', { kind: 'local', branch: 'feat/X-1' })).toEqual(['worktree', 'add', 'P', 'feat/X-1'])
  })
  it('creates a tracking branch from origin', () => {
    expect(worktreeAddArgs('P', { kind: 'origin', branch: 'feat/X-1' })).toEqual(['worktree', 'add', '--track', '-b', 'feat/X-1', 'P', 'origin/feat/X-1'])
  })
  it('detaches at origin/develop', () => {
    expect(worktreeAddArgs('P', { kind: 'develop' })).toEqual(['worktree', 'add', '--detach', 'P', 'origin/develop'])
  })
  it('gives no args when there is no source', () => {
    expect(worktreeAddArgs('P', { kind: 'none' })).toBeNull()
  })
})
