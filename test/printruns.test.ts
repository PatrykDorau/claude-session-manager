import { describe, it, expect } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { READY_TAKE_OVER_MS, consumeReady, drainDue, dueTakeOvers, isPrintCommand, isPrintEntry, markReadyAfter, parsePidFile, printRunsOf, readSessionSteps } from '../src/main/sessions/printruns'
import { terminalMode } from '../src/main/terminal/terminal'

describe('isPrintCommand', () => {
  it('detects -p before the prompt', () => {
    expect(isPrintCommand('claude.exe -p --model haiku "x"')).toBe(true)
  })
  it('detects --print', () => {
    expect(isPrintCommand('claude.exe --print "x"')).toBe(true)
  })
  it('ignores -p inside the prompt', () => {
    expect(isPrintCommand('claude.exe --resume 1234 "fix the -p flag"')).toBe(false)
  })
  it('is false for attach', () => {
    expect(isPrintCommand('claude.exe attach 76390463')).toBe(false)
  })
  it('handles a quoted exe path', () => {
    expect(isPrintCommand('"C:\\Program Files\\claude\\claude.exe" -p "x"')).toBe(true)
  })
  it('scans past the value of a value-taking option', () => {
    expect(isPrintCommand('claude.exe --model haiku -p "x"')).toBe(true)
    expect(isPrintCommand('claude.exe --resume abc --output-format json -p "x"')).toBe(true)
  })
  it('is false for an empty line', () => {
    expect(isPrintCommand('')).toBe(false)
  })
})

describe('isPrintEntry', () => {
  it('is true only for sdk-cli', () => {
    expect(isPrintEntry({ entrypoint: 'sdk-cli' })).toBe(true)
    expect(isPrintEntry({ entrypoint: 'cli' })).toBe(false)
    expect(isPrintEntry(null)).toBe(false)
  })
})

describe('printRunsOf', () => {
  const none = (): null => null
  it('includes an interactive agent whose pid file says sdk-cli', () => {
    const result = printRunsOf([{ sessionId: 'a', pid: 1, kind: 'interactive' }], () => ({ entrypoint: 'sdk-cli' }), none)
    expect(result).toEqual(new Map([['a', 1]]))
  })
  it('falls back to the command line when there is no pid file', () => {
    const result = printRunsOf([{ sessionId: 'a', pid: 2, kind: 'interactive' }], none, () => 'claude.exe -p "x"')
    expect(result).toEqual(new Map([['a', 2]]))
  })
  it('does not use the command line when the pid file exists', () => {
    const result = printRunsOf([{ sessionId: 'a', pid: 2, kind: 'interactive' }], () => ({ entrypoint: 'cli' }), () => 'claude.exe -p "x"')
    expect(result.size).toBe(0)
  })
  it('falls back to the command line when the pid file has no entrypoint', () => {
    const agents = [{ sessionId: 'a', pid: 2, kind: 'interactive' }]
    const result = printRunsOf(agents, () => ({}), () => 'claude.exe -p "x"')
    expect(result).toEqual(new Map([['a', 2]]))
  })
  it('excludes background agents', () => {
    const result = printRunsOf([{ sessionId: 'a', pid: 1, kind: 'background' }], () => ({ entrypoint: 'sdk-cli' }), none)
    expect(result.size).toBe(0)
  })
  it('excludes agents without a pid', () => {
    const result = printRunsOf([{ sessionId: 'a', pid: null, kind: 'interactive' }], () => ({ entrypoint: 'sdk-cli' }), none)
    expect(result.size).toBe(0)
  })
})

describe('terminalMode print', () => {
  const base = { isBackground: false, isLive: true, isAttachedElsewhere: false, isPrint: true, isPtyOpen: false }
  it('is print for a live print run without a pty', () => {
    expect(terminalMode(base)).toBe('print')
  })
  it('falls back to external when a pty is open', () => {
    expect(terminalMode({ ...base, isPtyOpen: true })).toBe('external')
  })
  it('leaves background unchanged', () => {
    expect(terminalMode({ ...base, isBackground: true })).toBe('attach')
  })
  it('is not print when not live', () => {
    expect(terminalMode({ ...base, isLive: false })).toBe('resume')
  })
})

describe('parsePidFile', () => {
  it('reads the entrypoint', () => {
    expect(parsePidFile('{"entrypoint":"sdk-cli","pid":1}')).toEqual({ entrypoint: 'sdk-cli' })
  })
  it('is null for missing text', () => {
    expect(parsePidFile(null)).toBeNull()
  })
  it('is null for invalid json', () => {
    expect(parsePidFile('{oops')).toBeNull()
  })
  it('is null for a non-object', () => {
    expect(parsePidFile('5')).toBeNull()
  })
})

describe('readSessionSteps', () => {
  it('returns steps in order from a transcript', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'steps-'))
    const file = join(dir, 's.jsonl')
    const lines = [
      { type: 'user', message: { role: 'user', content: 'do it' } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read', input: { file_path: 'a.ts' } }] } }
    ]
    writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
    const steps = await readSessionSteps(file)
    expect(steps.map((s) => s.role)).toEqual(['user', 'assistant', 'assistant'])
    expect(steps[0].text).toBe('do it')
    expect(steps[2].tools).toEqual(['Read a.ts'])
    rmSync(dir, { recursive: true, force: true })
  })
  it('returns an empty list for a missing file', async () => {
    expect(await readSessionSteps(join(tmpdir(), 'nope-missing.jsonl'))).toEqual([])
  })
  it('returns an empty list for null', async () => {
    expect(await readSessionSteps(null)).toEqual([])
  })
})

describe('dueTakeOvers', () => {
  it('returns pending ids that are no longer live', () => {
    expect(dueTakeOvers(new Set(['a', 'b']), new Set(['b']))).toEqual(['a'])
  })

  it('returns nothing for empty pending', () => {
    expect(dueTakeOvers(new Set(), new Set(['b']))).toEqual([])
  })
})

describe('drainDue', () => {
  it('removes due ids so a second drain yields nothing', () => {
    const pending = new Set(['a', 'b'])
    const live = new Set(['b'])
    expect(drainDue(pending, live)).toEqual(['a'])
    expect([...pending]).toEqual(['b'])
    expect(drainDue(pending, live)).toEqual([])
  })
})

describe('markReadyAfter', () => {
  it('marks ids ready only after the refresh has finished', async () => {
    const ready = new Map<string, number>()
    const seen: boolean[] = []
    const refresh = async (): Promise<void> => {
      seen.push(ready.has('a'))
    }
    await markReadyAfter(['a', 'b'], ready, refresh, () => 5)
    expect(seen).toEqual([false])
    expect([...ready]).toEqual([
      ['a', 5],
      ['b', 5]
    ])
  })
})

describe('consumeReady', () => {
  it('opens a fresh ready id once', () => {
    const ready = new Map([['a', 1000]])
    expect(consumeReady(ready, 'a', 1000 + READY_TAKE_OVER_MS)).toBe(true)
    expect(consumeReady(ready, 'a', 1000)).toBe(false)
  })
  it('drops an expired ready id without opening it', () => {
    const ready = new Map([['a', 1000]])
    expect(consumeReady(ready, 'a', 1001 + READY_TAKE_OVER_MS)).toBe(false)
    expect(ready.has('a')).toBe(false)
  })
  it('is false for an unknown id', () => {
    expect(consumeReady(new Map(), 'a', 0)).toBe(false)
  })
})
