import type { Autonomy, AutonomyChoice, Job, JobKind, JobState } from '../../../../main/orchestrator/orchestrator'
import type { MrRow } from '../../types'

export interface PickRow {
  kind: 'ticket' | 'review' | 'watch'
  key: string
  title: string
  repo: string | null
  autonomy: Autonomy
  isLive: boolean
}

export const ticketPickRows = (
  tickets: { key: string; summary: string; type: string | null }[],
  repoFor: (key: string) => string | null,
  liveKeys: Set<string>
): PickRow[] =>
  tickets.map((t) => ({
    kind: 'ticket',
    key: t.key,
    title: t.summary,
    repo: repoFor(t.key),
    autonomy: t.type === 'Bug' ? 'autonomous' : 'manual',
    isLive: liveKeys.has(t.key)
  }))

export const mrPickRows = (mrs: MrRow[], me: string | null, liveKeys: Set<string>): PickRow[] =>
  mrs.map((m) => ({
    kind: me !== null && m.author === me ? 'watch' : 'review',
    key: m.key,
    title: m.title,
    repo: null,
    autonomy: 'routine',
    isLive: liveKeys.has(m.key)
  }))

export interface RepoChoices {
  roots: { path: string; name: string }[]
  repoFor: (key: string) => string | null
}

export const repoChoices = (repos: { roots: { path: string; name: string }[]; byTicket: Record<string, string>; hintByTicket: Record<string, string> }): RepoChoices => {
  const roots = repos.roots
  const repoFor = (key: string): string | null => repos.byTicket[key] ?? repos.hintByTicket[key] ?? null
  return { roots, repoFor }
}

export const liveLast =(rows: PickRow[]): PickRow[] => [...rows.filter((r) => !r.isLive), ...rows.filter((r) => r.isLive)]

export type StatusGroup = 'new' | 'started' | 'live'

export const STATUS_GROUP_LABELS: Record<StatusGroup, string> = { new: 'Not started', started: 'Started', live: 'Live session' }

const NOT_STARTED_STATUSES = new Set(['to do', 'backlog', 'open', 'selected for development'])

export const statusGroupOf = (input: {
  status: string | null | undefined
  category: string | null | undefined
  isLive: boolean
  isWorkedOn: boolean
}): StatusGroup => {
  if (input.isLive) return 'live'
  if (input.isWorkedOn) return 'started'
  if (input.category) return input.category === 'new' ? 'new' : 'started'
  return NOT_STARTED_STATUSES.has((input.status ?? '').toLowerCase()) ? 'new' : 'started'
}

const STATUS_GROUP_ORDER: StatusGroup[] = ['new', 'started', 'live']

export const sortByStatusGroup = <T>(rows: T[], groupOf: (row: T) => StatusGroup): T[] => {
  const rowsOfGroup = (group: StatusGroup): T[] => rows.filter((row) => groupOf(row) === group)
  return STATUS_GROUP_ORDER.flatMap(rowsOfGroup)
}

export const groupByStatusGroup = <T>(rows: T[], groupOf: (row: T) => StatusGroup): { group: StatusGroup; rows: T[] }[] => {
  const toGroup = (group: StatusGroup): { group: StatusGroup; rows: T[] } => ({ group, rows: rows.filter((row) => groupOf(row) === group) })
  const isNotEmpty = (g: { rows: T[] }): boolean => g.rows.length > 0
  return STATUS_GROUP_ORDER.map(toGroup).filter(isNotEmpty)
}

const STATE_LABELS: Record<JobState, string> = {
  queued: 'queued',
  starting: 'starting',
  working: 'working',
  waiting: 'waiting for you',
  handoff: 'waiting for handoff',
  finished: 'finished',
  failed: 'failed'
}

export const stateLabel = (state: JobState, kind: JobKind): string =>
  kind === 'watch' && state === 'working' ? 'watching' : STATE_LABELS[state]

export const AUTONOMY_LEVELS: { value: AutonomyChoice; label: string; hint: string }[] = [
  { value: 'off', label: 'Off', hint: 'Not orchestrated: nothing is answered for you' },
  { value: 'routine', label: 'Permissions', hint: 'The judge answers tool permissions, never questions; handoffs wait for you' },
  { value: 'autonomous', label: 'Autonomous', hint: 'The judge also answers single questions; handoff, /clear and resume run on their own' }
]

export const choiceOfAutonomy = (autonomy: Autonomy): AutonomyChoice => (autonomy === 'manual' ? 'off' : autonomy)

export const choiceOf = (job: Job | null): AutonomyChoice => (job ? choiceOfAutonomy(job.autonomy) : 'off')

export const autonomyOfChoice = (choice: AutonomyChoice): Autonomy => (choice === 'off' ? 'manual' : choice)

export interface ActivityEntry {
  at: number
  jobId: string
  key: string
  kind: JobKind
  text: string
}

export const activityFeed = (jobs: Job[], jobFilter: string | null): ActivityEntry[] =>
  jobs
    .filter((j) => !jobFilter || j.id === jobFilter)
    .flatMap((j) => j.log.map((entry) => ({ at: entry.at, jobId: j.id, key: j.key, kind: j.kind, text: entry.text })))
    .sort((a, b) => b.at - a.at)

export const activityTone = (text: string): 'auto' | 'ask' | 'fail' | 'info' => {
  if (text.startsWith('auto:')) return 'auto'
  if (text.startsWith('escalated')) return 'ask'
  if (/fail|stall/i.test(text)) return 'fail'
  return 'info'
}

export const attentionCount =(jobs: Job[]): number =>
  jobs.filter((j) => j.state === 'waiting' || j.state === 'handoff').length
