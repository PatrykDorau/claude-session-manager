import { homedir } from 'node:os'
import { join } from 'node:path'

/** ~/.claude with forward slashes, for paths written into prompts and permission rules. */
export function claudeRootPosix(home = homedir()): string {
  return `${home.replace(/\\/g, '/')}/.claude`
}
export function claudeRoot(): string {
  return join(homedir(), '.claude')
}
export function projectsDir(): string {
  return join(claudeRoot(), 'projects')
}
export function ideDir(): string {
  return join(claudeRoot(), 'ide')
}
export function needsInputDir(): string {
  return join(claudeRoot(), 'needs-input')
}
export function activeDir(): string {
  return join(claudeRoot(), 'active')
}
export function jobsDir(): string {
  return join(claudeRoot(), 'jobs')
}
export function doneDir(): string {
  return join(claudeRoot(), 'done')
}
export function sessionsDir(): string {
  return join(claudeRoot(), 'sessions')
}
