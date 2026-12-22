import { readFile } from 'node:fs/promises'
import { agentMessages } from './agents'
import type { AgentStep } from './agents'

const VALUE_OPTIONS = new Set([
  '--model',
  '--resume',
  '-r',
  '--session-id',
  '--name',
  '--output-format',
  '--input-format',
  '--permission-mode',
  '--allowedTools',
  '--disallowedTools',
  '--add-dir',
  '--settings',
  '--append-system-prompt',
  '--system-prompt',
  '--max-turns',
  '--fallback-model',
  '--mcp-config',
  '--agents',
  '--effort'
])

const tokenOf = (m: RegExpMatchArray): string => m[1] ?? m[2]
const tokenize = (commandLine: string): string[] =>
  [...commandLine.matchAll(/"([^"]*)"|(\S+)/g)].map(tokenOf)

export const isPrintCommand = (commandLine: string): boolean => {
  const tokens = tokenize(commandLine).slice(1)
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (!token.startsWith('-')) return false
    if (token === '-p' || token === '--print') return true
    if (VALUE_OPTIONS.has(token)) i++
  }
  return false
}

export const isPrintEntry = (pidFile: { entrypoint?: string } | null): boolean =>
  pidFile?.entrypoint === 'sdk-cli'

export const printRunsOf = (
  agents: { sessionId: string; pid: number | null; kind: string }[],
  pidFileOf: (pid: number) => { entrypoint?: string } | null,
  commandLineOf: (pid: number) => string | null
): Map<string, number> => {
  const runs = new Map<string, number>()
  for (const agent of agents) {
    if (agent.kind === 'background' || agent.pid === null) continue
    const pidFile = pidFileOf(agent.pid)
    const isEntryKnown = pidFile?.entrypoint !== undefined
    const commandLine = isEntryKnown ? null : commandLineOf(agent.pid)
    const isPrint = isEntryKnown
      ? isPrintEntry(pidFile)
      : commandLine !== null && isPrintCommand(commandLine)
    if (isPrint) runs.set(agent.sessionId, agent.pid)
  }
  return runs
}

export const parsePidFile = (text: string | null): { entrypoint?: string } | null => {
  if (text === null) return null
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? { entrypoint: typeof parsed.entrypoint === 'string' ? parsed.entrypoint : undefined } : null
  } catch {
    return null
  }
}

export const dueTakeOvers = (pending: Set<string>, liveIds: Set<string>): string[] => {
  const isGone = (id: string): boolean => !liveIds.has(id)
  return [...pending].filter(isGone)
}

export const drainDue = (pending: Set<string>, liveIds: Set<string>): string[] => {
  const due = dueTakeOvers(pending, liveIds)
  for (const id of due) pending.delete(id)
  return due
}

export const READY_TAKE_OVER_MS = 60000

export const markReadyAfter = async (
  ids: string[],
  ready: Map<string, number>,
  refresh: () => Promise<void>,
  now: () => number
): Promise<void> => {
  await refresh()
  const at = now()
  for (const id of ids) ready.set(id, at)
}

export const consumeReady = (ready: Map<string, number>, id: string, now: number): boolean => {
  const at = ready.get(id)
  ready.delete(id)
  return at !== undefined && now - at <= READY_TAKE_OVER_MS
}

export const readSessionSteps = async (file: string | null): Promise<AgentStep[]> => {
  if (!file) return []
  try {
    const text = await readFile(file, 'utf8')
    return agentMessages(text.split(/\r?\n/).filter(Boolean))
  } catch {
    return []
  }
}
