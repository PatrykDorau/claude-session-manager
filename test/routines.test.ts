import { describe, it, expect } from 'vitest'
import {
  routineArgs,
  routineChangeArgs,
  routineBody,
  parseRunResult,
  parseRoutines,
  setEnabledPrompt
} from '../src/main/orchestrator/routines'

describe('routineArgs', () => {
  it('runs a lean haiku session that can only call RemoteTrigger', () => {
    const args = routineArgs('list them')
    expect(args.slice(0, 3)).toEqual(['-p', '--model', 'haiku'])
    expect(args).toContain('--strict-mcp-config')
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('')
    expect(args[args.indexOf('--tools') + 1]).toBe('RemoteTrigger')
    expect(args.slice(-2)).toEqual(['--', 'list them'])
  })
})

describe('routineChangeArgs', () => {
  it('starts a named haiku background session, where the user approves the change', () => {
    expect(routineChangeArgs('pause it')).toEqual([
      '--bg',
      '--model',
      'haiku',
      '--name',
      'Scheduled actions',
      'pause it'
    ])
  })
})

describe('routineBody', () => {
  it('builds a scheduled task without tools that sends the prompt', () => {
    const body = routineBody({
      name: 'Start',
      cron: '0 7 * * 1-5',
      prompt: 'ok',
      model: 'claude-haiku-5-5',
      environmentId: 'env_1'
    }) as {
      cron_expression: string
      enabled: boolean
      job_config: {
        ccr: {
          environment_id: string
          session_context: unknown
          events: { data: { message: unknown } }[]
        }
      }
    }
    expect(body.cron_expression).toBe('0 7 * * 1-5')
    expect(body.enabled).toBe(true)
    expect(body.job_config.ccr.environment_id).toBe('env_1')
    expect(body.job_config.ccr.session_context).toEqual({
      model: 'claude-haiku-5-5',
      allowed_tools: []
    })
    expect(body.job_config.ccr.events[0].data.message).toEqual({ role: 'user', content: 'ok' })
  })
})

describe('setEnabledPrompt', () => {
  it('names the trigger and the enabled flag', () => {
    expect(setEnabledPrompt('trig_1', false)).toContain(
      'trigger_id trig_1 and exactly this body: {"enabled":false}'
    )
  })
})

describe('parseRunResult', () => {
  it('reads the result of claude -p json output', () => {
    expect(parseRunResult('{"is_error":false,"result":" done "}')).toEqual({
      result: 'done',
      isError: false
    })
  })
  it('reports output that is not json as an error with its last line', () => {
    expect(parseRunResult('boom\nNot logged in')).toEqual({
      result: 'Not logged in',
      isError: true
    })
  })
})

describe('parseRoutines', () => {
  it('reads the routine list and drops entries without an id', () => {
    const text =
      'Here: [{"id":"trig_1","name":"Start","cron":"0 7 * * 1-5","isEnabled":true,"model":"claude-haiku-5-5","prompt":"ok","nextRunAt":"2026-12-04T07:04:59Z","lastStatus":"ROUTINE_RUN_STATUS_SUCCEEDED","lastFiredAt":null,"environmentId":"env_1"},{"name":"x"}]'
    expect(parseRoutines(text)).toEqual([
      {
        id: 'trig_1',
        name: 'Start',
        cron: '0 7 * * 1-5',
        isEnabled: true,
        model: 'claude-haiku-5-5',
        prompt: 'ok',
        nextRunAt: '2026-12-04T07:04:59Z',
        lastStatus: 'ROUTINE_RUN_STATUS_SUCCEEDED',
        lastFiredAt: null,
        environmentId: 'env_1'
      }
    ])
  })
  it('returns null when there is no array', () => {
    expect(parseRoutines('error: not logged in')).toBe(null)
  })
})
