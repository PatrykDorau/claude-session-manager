import type { RestoreSource } from '../../renderer/src/types'

const WORKTREE_PATH = /^(.+?)[\\/]\.claude[\\/]worktrees[\\/][^\\/]+[\\/]?$/

export const worktreeRepoRoot = (path: string): string | null => WORKTREE_PATH.exec(path)?.[1] ?? null

export const branchOf = (gitBranch: string | null): string | null =>
  gitBranch && gitBranch !== 'HEAD' ? gitBranch : null

export const pickRestoreSource = (
  branch: string | null,
  refs: { isLocal: boolean; isOrigin: boolean; isDevelop: boolean }
): RestoreSource => {
  if (branch && refs.isLocal) return { kind: 'local', branch }
  if (branch && refs.isOrigin) return { kind: 'origin', branch }
  if (refs.isDevelop) return { kind: 'develop' }
  return { kind: 'none' }
}

export const worktreeAddArgs = (path: string, source: RestoreSource): string[] | null => {
  if (source.kind === 'local') return ['worktree', 'add', path, source.branch]
  if (source.kind === 'origin') return ['worktree', 'add', '--track', '-b', source.branch, path, `origin/${source.branch}`]
  if (source.kind === 'develop') return ['worktree', 'add', '--detach', path, 'origin/develop']
  return null
}
