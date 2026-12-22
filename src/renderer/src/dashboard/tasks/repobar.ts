import type { TicketRepo } from '../../types'

export const pickRepoPath = (
  repos: TicketRepo[],
  current: string | null,
  fallback: string | null
): string | null => {
  const isListed = (path: string | null): boolean => {
    const isAt = (r: TicketRepo): boolean => r.path === path
    return !!path && repos.some(isAt)
  }
  if (isListed(current)) return current
  if (isListed(fallback)) return fallback
  return repos[0]?.path ?? null
}

export const isRepoBarShown = (repoCount: number, hiddenCount: number): boolean =>
  repoCount > 1 || hiddenCount > 0

const normalizeFolder = (path: string): string =>
  path.toLowerCase().replace(/\\/g, '/').replace(/\/+$/, '')

export const isSessionRepo = (selected: string | null, projectPath: string | null): boolean =>
  selected === null ||
  (projectPath !== null && normalizeFolder(selected) === normalizeFolder(projectPath))

export const isTaskMarking = (repo: TicketRepo | undefined): repo is TicketRepo =>
  !!repo && !repo.isTicketBranch && repo.taskPaths.length > 0
