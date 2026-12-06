import type { MissingFolder } from '../../types'

export interface MissingFolderText {
  message: string
  button: string | null
  warning: string | null
}

const buttonOf = (m: MissingFolder): string | null => {
  if (m.source.kind === 'local') return `Restore worktree from ${m.source.branch}`
  if (m.source.kind === 'origin') return `Restore worktree from origin/${m.source.branch}`
  if (m.source.kind === 'develop') return 'Restore worktree from origin/develop'
  return null
}

const warningOf = (m: MissingFolder): string | null => {
  if (m.source.kind === 'develop')
    return `${m.branch ? 'The branch no longer exists.' : 'The session had no branch.'} The restored folder will have origin/develop code, not the code this session worked on.`
  if (m.source.kind !== 'none') return null
  return m.repo
    ? 'Neither the branch nor origin/develop exists, so there is nothing to restore from.'
    : 'This folder is not a worktree under .claude/worktrees, so Cockpit cannot restore it.'
}

export const missingFolderText = (m: MissingFolder): MissingFolderText => ({
  message: m.branch ? `Folder not found: ${m.path} (branch ${m.branch})` : `Folder not found: ${m.path}`,
  button: buttonOf(m),
  warning: warningOf(m)
})

export const FOLDER_DELETED_MARK = ' · folder deleted'
