import { describe, it, expect } from 'vitest'
import { parseWorktreeRepo, parseWorktreeRoot } from '../src/main/git/worktree'

describe('parseWorktreeRepo', () => {
  it('extracts the parent repo name from a worktree .git file', () => {
    const c = 'gitdir: C:/Users/x/Desktop/Projekty/zwo/shop-fo-smarttv/.git/worktrees/ACSHOP-8028'
    expect(parseWorktreeRepo(c)).toBe('shop-fo-smarttv')
  })
  it('handles backslash paths', () => {
    const c = 'gitdir: C:\\Users\\x\\zwo\\kan-player-web\\.git\\worktrees\\feat-1'
    expect(parseWorktreeRepo(c)).toBe('kan-player-web')
  })
  it('tolerates a trailing newline and extra whitespace', () => {
    expect(parseWorktreeRepo('gitdir:   /home/u/repo-a/.git/worktrees/wt\n')).toBe('repo-a')
  })
  it('returns null for a normal (non-worktree) gitdir file', () => {
    expect(parseWorktreeRepo('gitdir: /home/u/repo/.git/modules/sub')).toBe(null)
  })
  it('returns null when there is no gitdir line', () => {
    expect(parseWorktreeRepo('ref: refs/heads/main')).toBe(null)
    expect(parseWorktreeRepo('')).toBe(null)
  })
})

describe('parseWorktreeRoot', () => {
  it('returns the main checkout folder of a linked worktree', () => {
    expect(parseWorktreeRoot('gitdir: C:/P/acme/beta-fo-smarttv/.git/worktrees/ACAPP-3361\n')).toBe('C:/P/acme/beta-fo-smarttv')
  })
  it('returns null for a .git file that is not a linked worktree', () => {
    expect(parseWorktreeRoot('gitdir: C:/P/x/.git/modules/sub')).toBeNull()
    expect(parseWorktreeRoot('nonsense')).toBeNull()
  })
})
