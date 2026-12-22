import type { Terminal } from '@xterm/xterm'

const SEND_QUEUED = '\x18'

export const attachClipboard = (term: Terminal, host: HTMLElement, onRefit?: () => void): void => {
  const paste = (): void => {
    const text = window.api.readClipboard()
    if (text) term.paste(text)
  }
  const copySelection = (): boolean => {
    if (!term.hasSelection()) return false
    window.api.copyText(term.getSelection())
    term.clearSelection()
    return true
  }
  term.attachCustomKeyEventHandler((e) => {
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === 'Enter') {
      e.preventDefault()
      if (e.type === 'keydown') term.input(SEND_QUEUED, true)
      return false
    }
    if (e.type !== 'keydown' || !e.ctrlKey || e.altKey) return true
    const key = e.key.toLowerCase()
    if (key === 'v') {
      e.preventDefault()
      paste()
      return false
    }
    if (key === 'c' && copySelection()) {
      e.preventDefault()
      return false
    }
    if (key === 'l' && !e.shiftKey) onRefit?.()
    return true
  })
  host.addEventListener('contextmenu', (e) => {
    e.preventDefault()
    if (!copySelection()) paste()
  })
}
