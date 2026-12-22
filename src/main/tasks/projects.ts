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

const hintWords = (key: string, title: string): string[] => {
  const prefix = ticketPrefix(key).toLowerCase().replace(/^sof/, '')
  const tagWords = (ticketTag(title)?.toLowerCase() ?? '').split(/[_-]/).filter(Boolean)
  const joins: string[] = []
  for (let from = 0; from < tagWords.length; from++) {
    for (let to = from + 2; to <= tagWords.length; to++) joins.push(tagWords.slice(from, to).join(''))
  }
  return [...new Set([prefix, ...tagWords, ...joins].filter(Boolean))]
}

export const hintRepo = (
  key: string,
  title: string,
  roots: { path: string; name: string }[]
): string | null => {
  const words = hintWords(key, title)
  const scoreOf = (root: { name: string }): number => {
    const segments = root.name.toLowerCase().split(/[-_]/)
    const isSegment = (word: string): boolean => segments.includes(word)
    return words.filter(isSegment).length
  }
  const scores = roots.map(scoreOf)
  const best = Math.max(0, ...scores)
  if (best < 2) return null
  const bestIndexOf = (score: number, index: number): number[] => (score === best ? [index] : [])
  const bestIndexes = scores.flatMap(bestIndexOf)
  return bestIndexes.length === 1 ? roots[bestIndexes[0]].path : null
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
