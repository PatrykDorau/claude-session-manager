export interface Routine {
  id: string
  name: string
  cron: string
  isEnabled: boolean
  model: string
  prompt: string
  nextRunAt: string | null
  lastStatus: string | null
  lastFiredAt: string | null
  environmentId: string | null
}

export interface NewRoutine {
  name: string
  cron: string
  prompt: string
  model: string
  environmentId: string
}

export const routineArgs = (prompt: string): string[] => [
  '-p',
  '--model',
  'haiku',
  '--output-format',
  'json',
  '--strict-mcp-config',
  '--setting-sources',
  '',
  '--disable-slash-commands',
  '--tools',
  'RemoteTrigger',
  '--allowedTools',
  'RemoteTrigger',
  '--',
  prompt
]

export const routineChangeArgs = (prompt: string): string[] => [
  '--bg',
  '--model',
  'haiku',
  '--name',
  'Scheduled actions',
  prompt
]

export const LIST_PROMPT =
  'Call the RemoteTrigger tool with action list. Reply with only a JSON array, no other text and no code fence. ' +
  'One object per trigger, copying values exactly: {"id": id, "name": name, "cron": cron_expression, "isEnabled": enabled, ' +
  '"model": derived_state.model, "prompt": derived_state.prompt, "nextRunAt": next_run_at, "lastStatus": last_run.status, ' +
  '"lastFiredAt": last_fired_at, "environmentId": job_config.ccr.environment_id}. Use null for a missing value.'

export const routineBody = (routine: NewRoutine): Record<string, unknown> => ({
  name: routine.name,
  cron_expression: routine.cron,
  enabled: true,
  job_config: {
    ccr: {
      environment_id: routine.environmentId,
      session_context: { model: routine.model, allowed_tools: [] },
      events: [
        {
          data: {
            type: 'user',
            message: { role: 'user', content: routine.prompt },
            parent_tool_use_id: null,
            session_id: '',
            uuid: crypto.randomUUID()
          }
        }
      ]
    }
  }
})

export const createPrompt = (routine: NewRoutine): string =>
  `Call the RemoteTrigger tool with action create and exactly this body: ${JSON.stringify(routineBody(routine))}. Do nothing else. Reply with one line: done, or the error text if the call failed.`

export const setEnabledPrompt = (id: string, isEnabled: boolean): string =>
  `Call the RemoteTrigger tool with action update, trigger_id ${id} and exactly this body: ${JSON.stringify({ enabled: isEnabled })}. Do nothing else. Reply with one line: done, or the error text if the call failed.`

export const parseRunResult = (stdout: string): { result: string; isError: boolean } => {
  try {
    const parsed = JSON.parse(stdout.slice(stdout.indexOf('{'))) as {
      result?: unknown
      is_error?: unknown
    }
    return {
      result: typeof parsed.result === 'string' ? parsed.result.trim() : '',
      isError: parsed.is_error === true
    }
  } catch {
    return { result: stdout.trim().split(/\r?\n/).pop() ?? '', isError: true }
  }
}

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value ? value : null

const toRoutine = (raw: Record<string, unknown>): Routine | null => {
  const id = textOrNull(raw.id)
  if (!id) return null
  return {
    id,
    name: textOrNull(raw.name) ?? id,
    cron: textOrNull(raw.cron) ?? '',
    isEnabled: raw.isEnabled === true,
    model: textOrNull(raw.model) ?? '',
    prompt: textOrNull(raw.prompt) ?? '',
    nextRunAt: textOrNull(raw.nextRunAt),
    lastStatus: textOrNull(raw.lastStatus),
    lastFiredAt: textOrNull(raw.lastFiredAt),
    environmentId: textOrNull(raw.environmentId)
  }
}

export const parseRoutines = (result: string): Routine[] | null => {
  const start = result.indexOf('[')
  const end = result.lastIndexOf(']')
  if (start < 0 || end <= start) return null
  try {
    const list = JSON.parse(result.slice(start, end + 1)) as unknown[]
    if (!Array.isArray(list)) return null
    const isObject = (x: unknown): x is Record<string, unknown> =>
      typeof x === 'object' && x !== null
    return list.filter(isObject).flatMap((x) => toRoutine(x) ?? [])
  } catch {
    return null
  }
}
