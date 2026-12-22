import { describe, it, expect } from 'vitest'
import {
  pickRepoPath,
  isTaskMarking,
  isRepoBarShown,
  isSessionRepo
} from '../src/renderer/src/dashboard/tasks/repobar'
import type { TicketRepo } from '../src/renderer/src/types'

const repo = (path: string, over: Partial<TicketRepo> = {}): TicketRepo => ({
  path,
  label: path,
  branch: null,
  isTicketBranch: false,
  isManual: false,
  count: 0,
  taskPaths: [],
  ...over
})

const repos = [repo('C:/a'), repo('C:/b')]

describe('pickRepoPath', () => {
  it('keeps the current pick while it is still listed', () => {
    expect(pickRepoPath(repos, 'C:/b', 'C:/a')).toBe('C:/b')
  })

  it('falls back to the session folder when the pick is gone', () => {
    expect(pickRepoPath(repos, 'C:/gone', 'C:/a')).toBe('C:/a')
  })

  it('takes the first repo without a pick or fallback', () => {
    expect(pickRepoPath(repos, null, null)).toBe('C:/a')
  })

  it('returns null without repos', () => {
    expect(pickRepoPath([], null, 'C:/a')).toBeNull()
  })
})

describe('isTaskMarking', () => {
  it('marks a repo off the ticket branch with task paths', () => {
    expect(isTaskMarking(repo('C:/a', { isTicketBranch: false, taskPaths: ['x'] }))).toBe(true)
  })

  it('does not mark a ticket-branch repo', () => {
    expect(isTaskMarking(repo('C:/a', { isTicketBranch: true, taskPaths: ['x'] }))).toBe(false)
  })

  it('does not mark without task paths', () => {
    expect(isTaskMarking(repo('C:/a', { isTicketBranch: false, taskPaths: [] }))).toBe(false)
  })

  it('does not mark a missing repo', () => {
    expect(isTaskMarking(undefined)).toBe(false)
  })
})

describe('isRepoBarShown', () => {
  it('shows the bar for two repos', () => {
    expect(isRepoBarShown(2, 0)).toBe(true)
  })

  it('hides the bar for a single repo with nothing hidden', () => {
    expect(isRepoBarShown(1, 0)).toBe(false)
  })

  it('shows the bar for a single repo when one is hidden', () => {
    expect(isRepoBarShown(1, 1)).toBe(true)
  })

  it('hides the bar without repos', () => {
    expect(isRepoBarShown(0, 0)).toBe(false)
  })
})

describe('isSessionRepo', () => {
  it('matches the same folder written with another case, slashes and a trailing slash', () => {
    expect(isSessionRepo('C:/Work/App/', 'c:\\work\\app')).toBe(true)
  })

  it('treats no selection as the session repo', () => {
    expect(isSessionRepo(null, 'C:/work/app')).toBe(true)
  })

  it('does not match another folder', () => {
    expect(isSessionRepo('C:/work/player', 'C:/work/app')).toBe(false)
  })

  it('does not match a selected folder when the session has none', () => {
    expect(isSessionRepo('C:/work/app', null)).toBe(false)
  })
})
