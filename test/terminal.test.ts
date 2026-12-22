import { describe, it, expect } from 'vitest'
import { terminalMode, attachArgs, resumeBackgroundArgs, pasteInput, STOP_TURN, createOpenGuard, runOpen, NOT_ATTACHABLE, isHandedOff, isStopping, STOP_GRACE_MS, attachStep } from '../src/main/terminal/terminal'

describe('attachStep', () => {
  it('spawns an attach client only when no pty is open', () => {
    expect(attachStep(false, false)).toBe('spawn')
    expect(attachStep(false, true)).toBe('spawn')
  })

  it('resizes an open pty to the size a renderer asked for instead of respawning it', () => {
    expect(attachStep(true, false)).toBe('resize')
  })

  it('keeps an open pty and its size for a main-process open', () => {
    expect(attachStep(true, true)).toBe('keep')
  })
})

describe('terminalMode', () => {
  it('attaches a background session that nobody else is attached to', () => {
    expect(terminalMode({ isBackground: true, isLive: true, isAttachedElsewhere: false, isPrint: false, isPtyOpen: false })).toBe('attach')
  })
  it('does not attach twice when the session is attached elsewhere', () => {
    expect(terminalMode({ isBackground: true, isLive: true, isAttachedElsewhere: true, isPrint: false, isPtyOpen: false })).toBe('elsewhere')
  })
  it('leaves a live interactive session to another terminal', () => {
    expect(terminalMode({ isBackground: false, isLive: true, isAttachedElsewhere: false, isPrint: false, isPtyOpen: false })).toBe('external')
  })
  it('offers to resume a closed session', () => {
    expect(terminalMode({ isBackground: false, isLive: false, isAttachedElsewhere: false, isPrint: false, isPtyOpen: false })).toBe('resume')
  })
})

describe('terminal args', () => {
  it('attaches by the 8-character agent id', () => {
    expect(attachArgs('01edb0c6-135e-4504-9c5b-833736cd2587')).toEqual(['attach', '01edb0c6'])
  })
  it('resumes in the background with the ticket as name', () => {
    expect(resumeBackgroundArgs('abc', 'ACAPP-1')).toEqual(['--bg', '--resume', 'abc', '--name', 'ACAPP-1'])
    expect(resumeBackgroundArgs('abc', null)).toEqual(['--bg', '--resume', 'abc'])
  })
})

describe('pasteInput', () => {
  it('wraps a multi-line prompt in a bracketed paste and submits it', () => {
    expect(pasteInput('line 1\n"quoted" line 2')).toBe('\x1b[200~line 1\n"quoted" line 2\x1b[201~\r')
  })
  it('stops a turn with Escape', () => {
    expect(STOP_TURN).toBe('\x1b')
  })
})

describe('createOpenGuard', () => {
  it('shares one in-flight open per session instead of starting a second one', async () => {
    const guard = createOpenGuard()
    let runs = 0
    const open = (): Promise<string> => guard.run('a', async () => {
      runs += 1
      await new Promise((r) => setTimeout(r, 10))
      return 'opened'
    })
    expect(await Promise.all([open(), open()])).toEqual(['opened', 'opened'])
    expect(runs).toBe(1)
  })
  it('marks an open as cancelled when the terminal is closed while it is starting', async () => {
    const guard = createOpenGuard()
    let isStillWanted: boolean | null = null
    const pending = guard.run('a', async (isCurrent) => {
      await new Promise((r) => setTimeout(r, 10))
      isStillWanted = isCurrent()
    })
    guard.cancel('a')
    await pending
    expect(isStillWanted).toBe(false)
  })
  it('keeps a later open current after an earlier cancel', async () => {
    const guard = createOpenGuard()
    guard.cancel('a')
    expect(await guard.run('a', async (isCurrent) => isCurrent())).toBe(true)
  })
})

describe('runOpen', () => {
  const later = (result: { error: string | null }): (() => Promise<{ error: string | null }>) => {
    const openLater = async (): Promise<{ error: string | null }> => {
      await new Promise((r) => setTimeout(r, 10))
      return result
    }
    return openLater
  }
  it('runs a full open again when it joined an attach-only open that could not attach', async () => {
    const guard = createOpenGuard()
    const attachOnly = runOpen(guard, 'a', true, later({ error: NOT_ATTACHABLE }))
    const full = runOpen(guard, 'a', false, later({ error: null }))
    expect(await attachOnly).toEqual({ error: NOT_ATTACHABLE })
    expect(await full).toEqual({ error: null })
  })
  it('keeps other errors of a joined open', async () => {
    const guard = createOpenGuard()
    const first = runOpen(guard, 'a', true, later({ error: 'folder missing' }))
    const full = runOpen(guard, 'a', false, later({ error: null }))
    await first
    expect(await full).toEqual({ error: 'folder missing' })
  })
})

describe('isHandedOff', () => {
  it('treats a session handed to VS Code in the last minute as attached elsewhere', () => {
    expect(isHandedOff(1000, 50000)).toBe(true)
    expect(isHandedOff(1000, 62000)).toBe(false)
    expect(isHandedOff(undefined, 5000)).toBe(false)
  })
})

describe('isStopping', () => {
  it('blocks opening while the stop runs and for the grace period after it', () => {
    expect(isStopping(Number.POSITIVE_INFINITY, 5000)).toBe(true)
    expect(isStopping(1000, 1000 + STOP_GRACE_MS - 1)).toBe(true)
    expect(isStopping(1000, 1000 + STOP_GRACE_MS)).toBe(false)
    expect(isStopping(undefined, 5000)).toBe(false)
  })
})
