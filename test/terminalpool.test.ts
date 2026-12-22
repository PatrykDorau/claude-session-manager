import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { disposed } = vi.hoisted(() => ({ disposed: vi.fn() }))

vi.mock('@xterm/xterm', () => {
  class Terminal {
    cols = 80
    rows = 24
    element: HTMLElement | undefined = undefined
    loadAddon = vi.fn()
    onData = vi.fn()
    open = vi.fn()
    focus = vi.fn()
    write = vi.fn()
    resize = vi.fn()
    dispose = disposed
  }
  return { Terminal }
})

vi.mock('@xterm/addon-fit', () => {
  class FitAddon {
    fit = vi.fn()
    proposeDimensions = vi.fn()
  }
  return { FitAddon }
})

vi.mock('../src/renderer/src/dashboard/terminal/termclipboard', () => ({ attachClipboard: vi.fn() }))
vi.mock('../src/renderer/src/dashboard/terminal/termlinks', () => ({ attachLinks: vi.fn() }))

const closeTerminal = vi.fn()
const detachListeners: ((id: string) => void)[] = []
const onPtyDetached = (cb: (id: string) => void): void => {
  detachListeners.push(cb)
}
const attachListeners: ((id: string, cols: number, rows: number) => void)[] = []
const onPtyAttached = (cb: (id: string, cols: number, rows: number) => void): void => {
  attachListeners.push(cb)
}

const stopListeners: ((id: string) => void)[] = []
const onPtyStopped = (cb: (id: string) => void): void => {
  stopListeners.push(cb)
}

const dataListeners:((id: string, chunk: string) => void)[] = []
const onPtyData = (cb: (id: string, chunk: string) => void): void => {
  dataListeners.push(cb)
}
const rekeyListeners: ((from: string, to: string) => void)[] = []
const onPtyRekey = (cb: (from: string, to: string) => void): void => {
  rekeyListeners.push(cb)
}
const ratioListeners: (() => void)[] = []
const matchMedia = vi.fn(() => ({
  addEventListener: (_type: string, cb: () => void): void => {
    ratioListeners.push(cb)
  }
}))
const fakeElement = ():{ className: string; remove: () => void } => ({
  className: '',
  remove: vi.fn()
})

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', { createElement: fakeElement })
  vi.stubGlobal('window', {
    devicePixelRatio: 1.5,
    matchMedia,
    api: {
      onPtyData,
      onPtyRekey,
      onPtyExit: vi.fn(),
      onPtyDetached,
      onPtyStopped,
      onPtyAttached,
      writeTerminal: vi.fn(),
      resizeTerminal: vi.fn(),
      closeTerminal
    }
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  disposed.mockClear()
  closeTerminal.mockClear()
})

describe('releaseTerminal', () => {
  it('keeps the terminal and its pty when it is acquired again in the same tick', async () => {
    const { acquireTerminal, releaseTerminal } =
      await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const first = acquireTerminal('swap')
    first.isAttached = true
    releaseTerminal('swap')
    const second = acquireTerminal('swap')
    vi.runAllTimers()
    expect(second).toBe(first)
    expect(disposed).not.toHaveBeenCalled()
    expect(closeTerminal).not.toHaveBeenCalled()
    releaseTerminal('swap')
    vi.runAllTimers()
  })

  it('disposes the terminal and closes its pty once the last user is gone', async () => {
    const { acquireTerminal, releaseTerminal } =
      await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('gone')
    entry.isAttached = true
    releaseTerminal('gone')
    expect(disposed).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(disposed).toHaveBeenCalledTimes(1)
    expect(closeTerminal).toHaveBeenCalledWith('gone')
  })
})

describe('refitTerminal', () => {
  it('remeasures, fits and sends the size to the pty of the shown terminal', async () => {
    const { acquireTerminal, releaseTerminal, refitTerminal } = await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('refit')
    Object.assign(entry.element, { isConnected: true })
    refitTerminal(entry)
    expect(entry.term.resize).toHaveBeenCalledWith(80, 24)
    expect(entry.fit.fit).toHaveBeenCalled()
    expect(window.api.resizeTerminal).toHaveBeenCalledWith('refit', 80, 24)
    releaseTerminal('refit')
    vi.runAllTimers()
  })

  it('does nothing while the terminal is not in the page', async () => {
    const { acquireTerminal, releaseTerminal, refitTerminal } = await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('hidden')
    refitTerminal(entry)
    expect(entry.fit.fit).not.toHaveBeenCalled()
    releaseTerminal('hidden')
    vi.runAllTimers()
  })
})

describe('screen scale change', () => {
  it('refits the shown terminals and sends their size to the pty when devicePixelRatio changes', async () => {
    const { acquireTerminal, releaseTerminal } =
      await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const shown = acquireTerminal('shown')
    Object.assign(shown.element, { isConnected: true, clientWidth: 400, clientHeight: 300 })
    const hidden = acquireTerminal('offscreen')
    expect(matchMedia).toHaveBeenCalledWith('(resolution: 1.5dppx)')
    const calls = matchMedia.mock.calls.length
    ratioListeners.splice(0).forEach((cb) => cb())
    expect(shown.fit.fit).toHaveBeenCalled()
    expect(window.api.resizeTerminal).toHaveBeenCalledWith('shown', 80, 24)
    expect(hidden.fit.fit).not.toHaveBeenCalled()
    expect(matchMedia.mock.calls.length).toBe(calls + 1)
    expect(ratioListeners).toHaveLength(1)
    releaseTerminal('shown')
    releaseTerminal('offscreen')
    vi.runAllTimers()
  })
})

describe('pty-rekey', () => {
  it('keeps the attached terminal when the view swaps the cleared id back to the old one', async () => {
    const { acquireTerminal, releaseTerminal } = await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('job')
    entry.isAttached = true
    const rekeyToCleared = (cb: (from: string, to: string) => void): void => cb('job', 'cleared')
    rekeyListeners.forEach(rekeyToCleared)
    const again = acquireTerminal('job')
    releaseTerminal('cleared')
    vi.runAllTimers()
    expect(again).toBe(entry)
    expect(disposed).not.toHaveBeenCalled()
    expect(closeTerminal).not.toHaveBeenCalled()
    releaseTerminal('job')
    vi.runAllTimers()
  })
})

describe('pty-detached', () => {
  it('pty-detached marks the entry detached and keeps the terminal', async () => {
    const { acquireTerminal, releaseTerminal } = await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('slept')
    entry.isAttached = true
    const term = entry.term
    const detachSlept = (cb: (id: string) => void): void => cb('slept')
    detachListeners.forEach(detachSlept)
    expect(entry.isAttached).toBe(false)
    expect(entry.isWaitingToAttach).toBe(true)
    expect(acquireTerminal('slept').term).toBe(term)
    vi.runAllTimers()
    expect(disposed).not.toHaveBeenCalled()
    expect(closeTerminal).not.toHaveBeenCalled()
    releaseTerminal('slept')
    releaseTerminal('slept')
    vi.runAllTimers()
    expect(closeTerminal).not.toHaveBeenCalled()
  })
})

describe('pty-stopped', () => {
  it('marks the entry stopped without waiting to attach again and tells its views', async () => {
    const { acquireTerminal, releaseTerminal } = await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('stopped')
    entry.isAttached = true
    const onStop = vi.fn()
    const onDetach = vi.fn()
    entry.onStop.add(onStop)
    entry.onDetach.add(onDetach)
    const stopIt = (cb: (id: string) => void): void => cb('stopped')
    stopListeners.forEach(stopIt)
    expect(entry.isAttached).toBe(false)
    expect(entry.isWaitingToAttach).toBe(false)
    expect(onStop).toHaveBeenCalledTimes(1)
    expect(onDetach).not.toHaveBeenCalled()
    releaseTerminal('stopped')
    vi.runAllTimers()
  })
})

describe('pool detach and attach notifications', () => {
  it('runs the entry detach callbacks and records the detach time', async () => {
    const { acquireTerminal, releaseTerminal } = await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('notify')
    entry.isAttached = true
    const onDetach = vi.fn()
    entry.onDetach.add(onDetach)
    vi.setSystemTime(5000)
    const detachNotify = (cb: (id: string) => void): void => cb('notify')
    detachListeners.forEach(detachNotify)
    expect(onDetach).toHaveBeenCalledTimes(1)
    expect(entry.detachedAt).toBe(5000)
    releaseTerminal('notify')
    vi.runAllTimers()
  })

  it('pty-attached from the main process marks a waiting entry attached at the pty size', async () => {
    const { acquireTerminal, releaseTerminal } = await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('main-open')
    entry.isWaitingToAttach = true
    const onAttach = vi.fn()
    entry.onAttach.add(onAttach)
    const attachMainOpen = (cb: (id: string, cols: number, rows: number) => void): void => cb('main-open', 120, 32)
    attachListeners.forEach(attachMainOpen)
    expect(entry.isAttached).toBe(true)
    expect(entry.isWaitingToAttach).toBe(false)
    expect(entry.term.resize).toHaveBeenCalledWith(120, 32)
    expect(onAttach).toHaveBeenCalledTimes(1)
    entry.isAttached = false
    releaseTerminal('main-open')
    vi.runAllTimers()
  })
})

describe('heartbeat', () => {
  it('sends terminal-seen right away when the document becomes visible', async () => {
    const markTerminalSeen = vi.fn()
    const listeners: Record<string, () => void> = {}
    const addEventListener = (name: string, cb: () => void): void => {
      listeners[name] = cb
    }
    vi.stubGlobal('document', { createElement: fakeElement, visibilityState: 'hidden', addEventListener })
    Object.assign(window.api, { markTerminalSeen })
    const { acquireTerminal, releaseTerminal, startHeartbeat } =
      await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('beat')
    Object.assign(entry.element, { isConnected: true, clientWidth: 400, clientHeight: 300 })
    entry.isAttached = true
    startHeartbeat()
    Object.assign(document, { visibilityState: 'visible' })
    listeners.visibilitychange()
    expect(markTerminalSeen).toHaveBeenCalledWith('beat')
    entry.isAttached = false
    releaseTerminal('beat')
    vi.runOnlyPendingTimers()
    vi.clearAllTimers()
  })
})

describe('visibleAttachedIds', () => {
  it('lists only attached terminals whose element is connected and sized', async () => {
    const { acquireTerminal, releaseTerminal, visibleAttachedIds } =
      await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const shown = acquireTerminal('shown')
    const hidden = acquireTerminal('hidden-tile')
    const idle = acquireTerminal('idle-tile')
    Object.assign(shown.element, { isConnected: true, clientWidth: 400, clientHeight: 300 })
    Object.assign(hidden.element, { isConnected: true, clientWidth: 0, clientHeight: 0 })
    Object.assign(idle.element, { isConnected: true, clientWidth: 400, clientHeight: 300 })
    shown.isAttached = true
    hidden.isAttached = true
    expect(visibleAttachedIds()).toEqual(['shown'])
    shown.isAttached = false
    hidden.isAttached = false
    releaseTerminal('shown')
    releaseTerminal('hidden-tile')
    releaseTerminal('idle-tile')
    vi.runAllTimers()
  })
})

describe('retainTerminal', () => {
  it('does nothing for a session without a pooled terminal', async () => {
    const { retainTerminal, releaseRetained } =
      await import('../src/renderer/src/dashboard/terminal/terminalpool')
    retainTerminal('none')
    releaseRetained('none')
    vi.runAllTimers()
    expect(disposed).not.toHaveBeenCalled()
    expect(closeTerminal).not.toHaveBeenCalled()
  })

  it('keeps the pty of a retained session after its last user is gone', async () => {
    const { acquireTerminal, releaseTerminal, retainTerminal, releaseRetained } =
      await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('hidden')
    entry.isAttached = true
    retainTerminal('hidden')
    releaseTerminal('hidden')
    vi.runAllTimers()
    expect(disposed).not.toHaveBeenCalled()
    expect(closeTerminal).not.toHaveBeenCalled()
    releaseRetained('hidden')
    vi.runAllTimers()
    expect(disposed).toHaveBeenCalledTimes(1)
    expect(closeTerminal).toHaveBeenCalledWith('hidden')
  })

  it('keeps a terminal opened after the retain', async () => {
    const { acquireTerminal, releaseTerminal, retainTerminal, releaseRetained } =
      await import('../src/renderer/src/dashboard/terminal/terminalpool')
    retainTerminal('later')
    const entry = acquireTerminal('later')
    entry.isAttached = true
    releaseTerminal('later')
    vi.runAllTimers()
    expect(closeTerminal).not.toHaveBeenCalled()
    releaseRetained('later')
    vi.runAllTimers()
    expect(closeTerminal).toHaveBeenCalledWith('later')
  })

  it('leaves a retained terminal that still has users to them', async () => {
    const { acquireTerminal, releaseTerminal, retainTerminal, releaseRetained } =
      await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('used')
    entry.isAttached = true
    retainTerminal('used')
    releaseRetained('used')
    vi.runAllTimers()
    expect(closeTerminal).not.toHaveBeenCalled()
    releaseTerminal('used')
    vi.runAllTimers()
    expect(closeTerminal).toHaveBeenCalledWith('used')
  })
})

describe('reconnect state', () => {
  it('marks the terminal reconnecting and clears it when output resumes, notifying each change once', async () => {
    const { acquireTerminal, releaseTerminal } = await import('../src/renderer/src/dashboard/terminal/terminalpool')
    const entry = acquireTerminal('rc')
    const changed = vi.fn()
    entry.onReconnect.add(changed)
    const emit = (chunk: string): void => dataListeners.forEach((cb) => cb('rc', chunk))
    emit('Reconnecting to 12bcbe86…\r\n')
    emit('Reconnecting to 12bcbe86…\r\n')
    expect(entry.reconnectingSince).not.toBeNull()
    expect(changed).toHaveBeenCalledTimes(1)
    emit('> prompt')
    expect(entry.reconnectingSince).toBeNull()
    expect(changed).toHaveBeenCalledTimes(2)
    releaseTerminal('rc')
    vi.runAllTimers()
  })
})
