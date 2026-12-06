export interface ProcLine {
  commandLine: string
  startedAt: number
}

export type ResumeTarget = { kind: 'attach'; attachId: string } | { kind: 'resume' }

const UUID = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
const SESSION_ID = new RegExp(`--session-id\\s+(${UUID})`, 'g')
const RESUME_ID = new RegExp(`--resume\\s+(${UUID})`)
const RESUME_PATH = new RegExp(`--resume\\s+"?[^\\s"]*[\\\\/](${UUID})\\.jsonl`)

const respawnedId = (commandLine: string): string[] => {
  const id = commandLine.includes('--fork-session') ? undefined : RESUME_PATH.exec(commandLine)?.[1]
  return id ? [id] : []
}

export const runningSessionIds = (procs: ProcLine[]): Set<string> =>
  new Set(
    procs.flatMap((p) => [
      ...[...p.commandLine.matchAll(SESSION_ID)].map((m) => m[1]),
      ...respawnedId(p.commandLine)
    ])
  )

export const findCopies = (procs: ProcLine[], isKnown: (id: string) => boolean = () => false): Map<string, string> => {
  const newest = new Map<string, { id: string; startedAt: number; isKnown: boolean }>()
  for (const proc of procs) {
    if (!proc.commandLine.includes('--fork-session')) continue
    const copyId = [...proc.commandLine.matchAll(SESSION_ID)][0]?.[1]
    const originId = RESUME_ID.exec(proc.commandLine)?.[1]
    if (!copyId || !originId || copyId === originId) continue
    const current = newest.get(originId)
    const isCopyKnown = isKnown(copyId)
    const isBetter = !current || (isCopyKnown !== current.isKnown ? isCopyKnown : proc.startedAt > current.startedAt)
    if (isBetter) {
      newest.set(originId, { id: copyId, startedAt: proc.startedAt, isKnown: isCopyKnown })
    }
  }
  return new Map([...newest].map(([originId, copy]) => [originId, copy.id]))
}

export const isAgentRunning = (
  agent: { kind: string; sessionId: string },
  running: Set<string>
): boolean => agent.kind !== 'background' || running.has(agent.sessionId)

export const agentOwner = (
  sessionId: string,
  copies: Map<string, string>,
  isKnown: (id: string) => boolean
): string => {
  if (isKnown(sessionId)) return sessionId
  for (const [originId, copyId] of copies) {
    if (copyId === sessionId) return originId
  }
  return sessionId
}

export const resumeTarget = (
  id: string,
  copies: Map<string, string>,
  running: Set<string>
): ResumeTarget => {
  const copyId = copies.get(id)
  if (copyId) return { kind: 'attach', attachId: copyId }
  if (running.has(id)) return { kind: 'attach', attachId: id }
  return { kind: 'resume' }
}
