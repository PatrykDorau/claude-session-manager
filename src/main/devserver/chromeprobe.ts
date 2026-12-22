import type { ChromePage } from './hostidle'

const PROBE_TIMEOUT_MS = 1500

const PROBE = `(() => {
  const w = window
  if (w.__cockpitInputAt === undefined) {
    w.__cockpitInputAt = null
    const mark = () => { w.__cockpitInputAt = Date.now() }
    addEventListener('pointerdown', mark, true)
    addEventListener('keydown', mark, true)
  }
  return { isFocused: document.hasFocus(), lastInputAt: w.__cockpitInputAt }
})()`

const UNUSED: ChromePage = { isFocused: false, lastInputAt: null }

interface Target {
  type?: string
  webSocketDebuggerUrl?: string
}

const toPage = (value: unknown): ChromePage => {
  const v = value as { isFocused?: unknown; lastInputAt?: unknown } | null
  return {
    isFocused: v?.isFocused === true,
    lastInputAt: typeof v?.lastInputAt === 'number' ? v.lastInputAt : null
  }
}

const probePage = (url: string): Promise<ChromePage> =>
  new Promise((resolve) => {
    const socket = new WebSocket(url)
    const finish = (page: ChromePage): void => {
      clearTimeout(timer)
      resolve(page)
      socket.close()
    }
    const giveUp = (): void => finish(UNUSED)
    const timer = setTimeout(giveUp, PROBE_TIMEOUT_MS)
    const send = (): void =>
      socket.send(
        JSON.stringify({
          id: 1,
          method: 'Runtime.evaluate',
          params: { expression: PROBE, returnByValue: true }
        })
      )
    const read = (event: MessageEvent): void => {
      try {
        const reply = JSON.parse(String(event.data)) as {
          id?: number
          result?: { result?: { value?: unknown } }
        }
        if (reply.id === 1) finish(toPage(reply.result?.result?.value))
      } catch {
        finish(UNUSED)
      }
    }
    socket.addEventListener('open', send)
    socket.addEventListener('message', read)
    socket.addEventListener('error', giveUp)
  })

export const probeChromePages = async (port: number): Promise<ChromePage[]> => {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    })
    const targets = (await res.json()) as Target[]
    const isPage = (t: Target): t is Target & { webSocketDebuggerUrl: string } =>
      t.type === 'page' && typeof t.webSocketDebuggerUrl === 'string'
    const probeTarget = (t: Target & { webSocketDebuggerUrl: string }): Promise<ChromePage> =>
      probePage(t.webSocketDebuggerUrl)
    return await Promise.all(targets.filter(isPage).map(probeTarget))
  } catch {
    return []
  }
}
