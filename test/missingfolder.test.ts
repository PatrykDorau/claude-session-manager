import { describe, it, expect } from 'vitest'
import { missingFolderText } from '../src/renderer/src/dashboard/terminal/missingfolder'
import type { MissingFolder } from '../src/renderer/src/types'

const PATH = 'C:\\r\\.claude\\worktrees\\ACAPP-3868'
const base: MissingFolder = { path: PATH, repo: 'C:\\r', branch: 'feat/X-1', source: { kind: 'none' } }

describe('missingFolderText', () => {
  it('offers the local branch', () => {
    expect(missingFolderText({ ...base, source: { kind: 'local', branch: 'feat/X-1' } })).toEqual({
      message: `Folder not found: ${PATH} (branch feat/X-1)`,
      button: 'Restore worktree from feat/X-1',
      warning: null
    })
  })
  it('offers the origin branch', () => {
    expect(missingFolderText({ ...base, source: { kind: 'origin', branch: 'feat/X-1' } })).toEqual({
      message: `Folder not found: ${PATH} (branch feat/X-1)`,
      button: 'Restore worktree from origin/feat/X-1',
      warning: null
    })
  })
  it('offers origin/develop with a warning', () => {
    expect(missingFolderText({ ...base, source: { kind: 'develop' } })).toEqual({
      message: `Folder not found: ${PATH} (branch feat/X-1)`,
      button: 'Restore worktree from origin/develop',
      warning: 'The branch no longer exists. The restored folder will have origin/develop code, not the code this session worked on.'
    })
  })
  it('explains that nothing can be restored in a repo without the branch or develop', () => {
    expect(missingFolderText(base)).toEqual({
      message: `Folder not found: ${PATH} (branch feat/X-1)`,
      button: null,
      warning: 'Neither the branch nor origin/develop exists, so there is nothing to restore from.'
    })
  })
  it('explains that a folder outside .claude/worktrees cannot be restored', () => {
    expect(missingFolderText({ ...base, repo: null })).toEqual({
      message: `Folder not found: ${PATH} (branch feat/X-1)`,
      button: null,
      warning: 'This folder is not a worktree under .claude/worktrees, so Cockpit cannot restore it.'
    })
  })
  it('leaves the branch out of the message when the session has none', () => {
    expect(missingFolderText({ ...base, branch: null, source: { kind: 'develop' } }).message).toBe(`Folder not found: ${PATH}`)
  })
  it('does not claim a branch was deleted when the session had none', () => {
    expect(missingFolderText({ ...base, branch: null, source: { kind: 'develop' } }).warning).toBe(
      'The session had no branch. The restored folder will have origin/develop code, not the code this session worked on.'
    )
  })
})
