import { describe, it, expect } from 'vitest'
import {
  editedPathsOf,
  repoRootOf,
  isTicketBranch,
  mergeRepos,
  labelRepos,
  markedTaskPaths
} from '../src/main/git/ticketrepos'

describe('markedTaskPaths', () => {
  const repo = (path: string): { path: string; branch: string; isManual: boolean; taskPaths: string[] } => ({
    path,
    branch: 'develop',
    isManual: false,
    taskPaths: [`${path}/a.ts`]
  })

  it('drops task paths of a session folder on a non-ticket branch', () => {
    expect(markedTaskPaths(repo('C:/Work/App'), ['c:\\work\\app\\'])).toEqual([])
  })

  it('keeps task paths of a repo that is not a session folder', () => {
    expect(markedTaskPaths(repo('C:/Work/Lib'), ['C:/Work/App'])).toEqual(['C:/Work/Lib/a.ts'])
  })
})

describe('editedPathsOf', () => {
  it('returns paths of edit tool_use blocks only', () => {
    const entry = {
      message: {
        content: [
          { type: 'tool_use', name: 'Edit', input: { file_path: 'C:/r/a.ts' } },
          { type: 'tool_use', name: 'Read', input: { file_path: 'C:/r/b.ts' } },
          { type: 'tool_use', name: 'NotebookEdit', input: { notebook_path: 'C:/r/n.ipynb' } }
        ]
      }
    }
    expect(editedPathsOf(entry)).toEqual(['C:/r/a.ts', 'C:/r/n.ipynb'])
  })

  it('returns empty for non-entries', () => {
    expect(editedPathsOf('x')).toEqual([])
    expect(editedPathsOf({})).toEqual([])
  })
})

describe('repoRootOf', () => {
  it('walks up from the nearest existing ancestor', () => {
    expect(
      repoRootOf(
        'C:/r/src/gone.ts',
        (d) => d === 'C:/r',
        (p) => p !== 'C:/r/src/gone.ts'
      )
    ).toBe('C:/r')
  })

  it('tests the drive root before giving up', () => {
    expect(
      repoRootOf(
        'C:/x.ts',
        (d) => d === 'C:' || d === 'C:/',
        () => true
      )
    ).toBe('C:')
  })

  it('returns null outside any repo', () => {
    expect(
      repoRootOf(
        'C:/tmp/x.txt',
        () => false,
        () => true
      )
    ).toBeNull()
  })
})

describe('isTicketBranch', () => {
  it('matches bounded ticket keys case-insensitively', () => {
    expect(isTicketBranch('fix/SOFKRS-123-x', 'SOFKRS-123')).toBe(true)
    expect(isTicketBranch('fix/sofkrs-123-x', 'SOFKRS-123')).toBe(true)
    expect(isTicketBranch('fix/SOFKRS-1234-x', 'SOFKRS-123')).toBe(false)
    expect(isTicketBranch('fix/XSOFKRS-123', 'SOFKRS-123')).toBe(false)
    expect(isTicketBranch(null, 'SOFKRS-123')).toBe(false)
  })
})

describe('mergeRepos', () => {
  const found = [
    { path: 'C:\\w\\stv', branch: 'fix/K-1', isManual: false, taskPaths: ['a'] },
    { path: 'c:/w/stv/', branch: 'fix/K-1', isManual: false, taskPaths: ['b'] }
  ]

  it('dedupes and unions taskPaths', () => {
    const merged = mergeRepos(found, [], [])
    expect(merged).toHaveLength(1)
    expect(merged[0].taskPaths).toEqual(['a', 'b'])
  })

  it('appends manual repos not already found', () => {
    const merged = mergeRepos(found, ['C:/w/pw', 'c:/w/stv'], [])
    expect(merged).toHaveLength(2)
    expect(merged[1]).toEqual({ path: 'C:/w/pw', branch: null, isManual: true, taskPaths: [] })
  })

  it('drops hidden repos', () => {
    expect(mergeRepos(found, [], ['c:/w/stv'])).toEqual([])
  })
})

describe('labelRepos', () => {
  it('adds branch when names collide', () => {
    expect(
      labelRepos([
        { path: 'C:/a/player-web', branch: 'develop' },
        { path: 'C:/b/player-web', branch: 'fix/K-1' }
      ])
    ).toEqual(['player-web · develop', 'player-web · fix/K-1'])
  })

  it('names a worktree after its repo', () => {
    expect(
      labelRepos([
        { path: 'C:/p/player-web', branch: 'develop' },
        { path: 'C:/p/player-web/.claude/worktrees/K-1', branch: 'fix/K-1' }
      ])
    ).toEqual(['player-web · develop', 'player-web · fix/K-1'])
    expect(
      labelRepos([{ path: 'C:/p/player-web/.claude/worktrees/K-1', branch: 'fix/K-1' }])
    ).toEqual(['player-web'])
  })

  it('uses plain names when unique', () => {
    expect(
      labelRepos([
        { path: 'C:/a/x', branch: 'd' },
        { path: 'C:/a/y', branch: 'd' }
      ])
    ).toEqual(['x', 'y'])
  })

  it('falls back to parent folder without branch', () => {
    expect(
      labelRepos([
        { path: 'C:/a/x', branch: null },
        { path: 'C:/b/x', branch: null }
      ])
    ).toEqual(['x · a', 'x · b'])
  })
})
