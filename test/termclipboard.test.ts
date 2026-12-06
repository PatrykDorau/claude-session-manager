import { describe, it, expect } from 'vitest'
import type { Terminal } from '@xterm/xterm'
import { attachClipboard } from '../src/renderer/src/dashboard/terminal/termclipboard'

const setup = (): { press: (init: Partial<KeyboardEvent>) => boolean; sent: string[] } => {
  let handler: (e: KeyboardEvent) => boolean = () => true
  const sent: string[] = []
  const term = {
    attachCustomKeyEventHandler: (h: (e: KeyboardEvent) => boolean) => (handler = h),
    input: (data: string) => sent.push(data)
  } as unknown as Terminal
  const host = { addEventListener: () => undefined } as unknown as HTMLElement
  attachClipboard(term, host)
  const press = (init: Partial<KeyboardEvent>): boolean =>
    handler({
      type: 'keydown',
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      key: '',
      preventDefault: () => undefined,
      ...init
    } as KeyboardEvent)
  return { press, sent }
}

describe('attachClipboard', () => {
  it('sends Ctrl+X to the session on Ctrl+Enter, which sends a queued message', () => {
    const { press, sent } = setup()
    expect(press({ ctrlKey: true, key: 'Enter' })).toBe(false)
    expect(press({ type: 'keypress', ctrlKey: true, key: 'Enter' })).toBe(false)
    expect(sent).toEqual(['\x18'])
  })
  it('leaves plain Enter and Shift+Enter to the terminal', () => {
    const { press, sent } = setup()
    expect(press({ key: 'Enter' })).toBe(true)
    expect(press({ ctrlKey: true, shiftKey: true, key: 'Enter' })).toBe(true)
    expect(sent).toEqual([])
  })
})
