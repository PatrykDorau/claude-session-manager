import { sameFolder } from '../tasks/projects'

export type RepoCandidate = {
  path: string
  branch: string | null
  isManual: boolean
  taskPaths: string[]
}

const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const pathOfBlock = (block: unknown): string[] => {
  if (!isRecord(block) || block.type !== 'tool_use') return []
  if (typeof block.name !== 'string' || !EDIT_TOOLS.includes(block.name)) return []
  const input = block.input
  if (!isRecord(input)) return []
  const path = input.file_path ?? input.notebook_path
  return typeof path === 'string' ? [path] : []
}

export const editedPathsOf = (entry: unknown): string[] => {
  if (!isRecord(entry) || !isRecord(entry.message)) return []
  const content = entry.message.content
  return Array.isArray(content) ? content.flatMap(pathOfBlock) : []
}

const parentOf = (path: string): string | null => {
  const trimmed = path.replace(/[\\/]+$/, '')
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  if (index < 0) return null
  if (index === 0) return trimmed.length > 1 ? trimmed.slice(0, 1) : null
  return trimmed.slice(0, index)
}

export const repoRootOf = (
  path: string,
  isGitRoot: (dir: string) => boolean,
  isExisting: (p: string) => boolean
): string | null => {
  let current: string | null = path
  while (current !== null && !isExisting(current)) current = parentOf(current)
  while (current !== null && !isGitRoot(current)) current = parentOf(current)
  return current
}

const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const isTicketBranch = (branch: string | null, ticket: string): boolean => {
  if (!branch) return false
  return new RegExp(`(?<![A-Za-z0-9])${escapeRegex(ticket)}(?!\\d)`, 'i').test(branch)
}

export const mergeRepos = (
  found: RepoCandidate[],
  manual: string[],
  hidden: string[]
): RepoCandidate[] => {
  const merged: RepoCandidate[] = []
  const add = (candidate: RepoCandidate): void => {
    const isSamePath = (repo: RepoCandidate): boolean => sameFolder(repo.path, candidate.path)
    const existing = merged.find(isSamePath)
    if (!existing) {
      merged.push({ ...candidate, taskPaths: [...candidate.taskPaths] })
      return
    }
    const addTaskPath = (taskPath: string): void => {
      if (!existing.taskPaths.includes(taskPath)) existing.taskPaths.push(taskPath)
    }
    candidate.taskPaths.forEach(addTaskPath)
  }
  const addManual = (path: string): void =>
    add({ path, branch: null, isManual: true, taskPaths: [] })
  const isVisible = (repo: RepoCandidate): boolean => {
    const isHidden = (entry: string): boolean => sameFolder(entry, repo.path)
    return !hidden.some(isHidden)
  }
  found.forEach(add)
  manual.forEach(addManual)
  return merged.filter(isVisible)
}

export const markedTaskPaths = (repo: RepoCandidate, sessionRoots: string[]): string[] => {
  const isSameRoot = (root: string): boolean => sameFolder(root, repo.path)
  return sessionRoots.some(isSameRoot) ? [] : repo.taskPaths
}

const WORKTREE_MARK =/[\\/]\.claude[\\/]worktrees[\\/]/

const repoBasePath = (path: string): string => {
  const match = WORKTREE_MARK.exec(path)
  return match ? path.slice(0, match.index) : path
}

const isNonEmpty = (segment: string): boolean => segment.length > 0

const segmentsOf = (path: string): string[] => path.split(/[\\/]+/).filter(isNonEmpty)

const lastSegment = (parts: string[]): string => parts[parts.length - 1] ?? ''

export const labelRepos = (repos: { path: string; branch: string | null }[]): string[] => {
  const toSegments = (repo: { path: string }): string[] => segmentsOf(repoBasePath(repo.path))
  const segments = repos.map(toSegments)
  const names = segments.map(lastSegment)
  const labelAt = (repo: { branch: string | null }, index: number): string => {
    const name = names[index]
    const isSameName = (other: string): boolean => other === name
    if (names.filter(isSameName).length < 2) return name
    const suffix = repo.branch ?? segments[index][segments[index].length - 2] ?? ''
    return `${name} · ${suffix}`
  }
  return repos.map(labelAt)
}
