import { describe, expect, it } from 'vitest'
import { changeCount, ticketWorktrees } from '../src/main/git/ticketreposgit'

const PORCELAIN = [
  'worktree C:/repo',
  'HEAD 1111111111111111111111111111111111111111',
  'branch refs/heads/develop',
  '',
  'worktree C:/repo/.claude/worktrees/K-1',
  'HEAD 2222222222222222222222222222222222222222',
  'branch refs/heads/fix/K-1-x',
  '',
  'worktree C:/repo/.claude/worktrees/K-12',
  'HEAD 3333333333333333333333333333333333333333',
  'branch refs/heads/fix/K-12-y',
  '',
  'worktree C:/repo/.claude/worktrees/detached',
  'HEAD 4444444444444444444444444444444444444444',
  'detached',
  ''
].join('\n')

describe('ticketWorktrees', () => {
  it('keeps only worktrees on a branch of the ticket', () => {
    expect(ticketWorktrees(PORCELAIN, 'K-1')).toEqual([
      { path: 'C:/repo/.claude/worktrees/K-1', branch: 'fix/K-1-x' }
    ])
  })

  it('skips detached worktrees and handles CRLF', () => {
    expect(ticketWorktrees(PORCELAIN.replace(/\n/g, '\r\n'), 'K-12')).toEqual([
      { path: 'C:/repo/.claude/worktrees/K-12', branch: 'fix/K-12-y' }
    ])
  })
})

describe('changeCount', () => {
  it('counts the union of diff and status paths without noise', async () => {
    const run = async (args: string[]): Promise<{ isOk: boolean; out: string }> => {
      if (args.includes('diff')) return { isOk: true, out: 'a.ts\n' }
      if (args.includes('status')) return { isOk: true, out: ' M a.ts\n?? b.ts\n?? node_modules/x\n' }
      return { isOk: false, out: '' }
    }
    expect(await changeCount(run, 'abc')).toBe(2)
  })

  it('runs the diff with unquoted paths so non-ASCII names match status', async () => {
    const calls: string[][] = []
    const run = async (args: string[]): Promise<{ isOk: boolean; out: string }> => {
      calls.push(args)
      if (args.includes('diff')) return { isOk: true, out: 'zażółć.ts\n' }
      return { isOk: true, out: ' M zażółć.ts\n' }
    }
    expect(await changeCount(run, 'abc')).toBe(1)
    expect(calls).toContainEqual(['-c', 'core.quotePath=false', 'diff', '--name-only', 'abc'])
    expect(calls).toContainEqual(['-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all'])
  })

  it('ignores output of failed git calls', async () => {
    const run = async (args: string[]): Promise<{ isOk: boolean; out: string }> =>
      args.includes('diff') ? { isOk: false, out: 'junk.ts\n' } : { isOk: true, out: '?? b.ts\n' }
    expect(await changeCount(run, 'abc')).toBe(1)
  })
})
