import { ticketPrefix } from './tasks'

export interface ProjectRule {
  prefix: string
  tag: string | null
}

export interface Project {
  name: string
  path: string
  rules: ProjectRule[]
}

const TAG_PATTERN = /^\s*\[([^\]]+)\]/

export const ticketTag = (title: string): string | null => {
  const match = TAG_PATTERN.exec(title)
  return match ? match[1].trim().toUpperCase() : null
}

const normalizeFolder = (path: string): string =>
  path.toLowerCase().replace(/\\/g, '/').replace(/\/+$/, '')

export const sameFolder = (a: string, b: string): boolean =>
  normalizeFolder(a) === normalizeFolder(b)

const hasRule = (project: Project, prefix: string, tag: string | null): boolean => {
  const isSameRule = (rule: ProjectRule): boolean => rule.prefix === prefix && rule.tag === tag
  return project.rules.some(isSameRule)
}

export const resolveProject = (key: string, title: string, projects: Project[]): string | null => {
  const prefix = ticketPrefix(key)
  const tag = ticketTag(title)
  if (tag) {
    const isTagged = (project: Project): boolean => hasRule(project, prefix, tag)
    const tagged = projects.find(isTagged)
    if (tagged) return tagged.path
  }
  const isPrefixOnly = (project: Project): boolean => hasRule(project, prefix, null)
  const prefixOnly = projects.filter(isPrefixOnly)
  return prefixOnly.length === 1 ? prefixOnly[0].path : null
}

const folderName = (path: string): string => {
  const segments = path.replace(/\\/g, '/').split('/').filter(Boolean)
  return segments[segments.length - 1] ?? path
}

export const learnRule = (
  projects: Project[],
  key: string,
  title: string,
  path: string
): Project[] => {
  const resolved = resolveProject(key, title, projects)
  if (resolved && sameFolder(resolved, path)) return projects
  const rule: ProjectRule = { prefix: ticketPrefix(key), tag: ticketTag(title) }
  const isTarget = (project: Project): boolean => sameFolder(project.path, path)
  if (!projects.some(isTarget)) {
    return [...projects, { name: folderName(path), path, rules: [rule] }]
  }
  const addRule = (project: Project): Project => {
    if (!isTarget(project) || hasRule(project, rule.prefix, rule.tag)) return project
    return { ...project, rules: [...project.rules, rule] }
  }
  return projects.map(addRule)
}

export const migrateRepoByPrefix = (
  projects: Project[],
  repoByPrefix: Record<string, string>
): Project[] => {
  if (projects.length > 0) return projects
  const toProject = ([prefix, path]: [string, string]): Project => ({
    name: folderName(path),
    path,
    rules: [{ prefix, tag: null }]
  })
  return Object.entries(repoByPrefix).map(toProject)
}
