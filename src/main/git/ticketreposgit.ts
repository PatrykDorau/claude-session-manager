import { isNoisePath, parseStatusPaths } from './ide'
import { isTicketBranch } from './ticketrepos'

type GitRun = (args: string[]) => Promise<{ isOk: boolean; out: string }>

const BRANCH_PREFIX = 'refs/heads/'

const worktreeOf = (block: string): { path: string; branch: string } | null => {
  const lines = block.split(/\r?\n/)
  const isPathLine = (line: string): boolean => line.startsWith('worktree ')
  const isBranchLine = (line: string): boolean => line.startsWith(`branch ${BRANCH_PREFIX}`)
  const path = lines.find(isPathLine)?.slice('worktree '.length)
  const branch = lines.find(isBranchLine)?.slice(`branch ${BRANCH_PREFIX}`.length)
  return path && branch ? { path, branch } : null
}

export const ticketWorktrees = (
  porcelain: string,
  ticket: string
): { path: string; branch: string }[] => {
  const isTicketWorktree = (
    entry: { path: string; branch: string } | null
  ): entry is { path: string; branch: string } =>
    entry !== null && isTicketBranch(entry.branch, ticket)
  return porcelain
    .split(/\r?\n\r?\n/)
    .map(worktreeOf)
    .filter(isTicketWorktree)
}

const isNonEmpty = (line: string): boolean => line.length > 0

export const changeCount = async (run: GitRun, base: string): Promise<number> => {
  const [diff, status] = await Promise.all([
    run(['-c', 'core.quotePath=false', 'diff', '--name-only', base]),
    run(['-c', 'core.quotePath=false', 'status', '--porcelain', '--untracked-files=all'])
  ])
  const diffPaths = diff.isOk ? diff.out.split(/\r?\n/).filter(isNonEmpty) : []
  const statusPaths = status.isOk ? parseStatusPaths(status.out) : []
  const isRelevant = (path: string): boolean => !isNoisePath(path)
  return new Set([...diffPaths, ...statusPaths].filter(isRelevant)).size
}
