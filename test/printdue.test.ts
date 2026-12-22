import { describe, it, expect, vi } from 'vitest'

const setup = async (): Promise<{ emit: (id: string) => void; subscribePrintDue: typeof import('../src/renderer/src/dashboard/terminal/printdue').subscribePrintDue; onPrintTakeOverDue: ReturnType<typeof vi.fn> }> => {
  vi.resetModules()
  let handler: (id: string) => void = () => {}
  const onPrintTakeOverDue = vi.fn((cb: (id: string) => void) => {
    handler = cb
  })
  vi.stubGlobal('window', { api: { onPrintTakeOverDue } })
  const { subscribePrintDue } = await import('../src/renderer/src/dashboard/terminal/printdue')
  return { emit: (id) => handler(id), subscribePrintDue, onPrintTakeOverDue }
}

describe('subscribePrintDue', () => {
  it('registers the preload listener once and routes by session id', async () => {
    const { emit, subscribePrintDue, onPrintTakeOverDue } = await setup()
    const a = vi.fn()
    const b = vi.fn()
    subscribePrintDue('a', a)
    subscribePrintDue('b', b)
    emit('a')
    expect(onPrintTakeOverDue).toHaveBeenCalledTimes(1)
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).not.toHaveBeenCalled()
  })

  it('stops notifying after unsubscribe', async () => {
    const { emit, subscribePrintDue } = await setup()
    const a = vi.fn()
    const unsubscribe = subscribePrintDue('a', a)
    unsubscribe()
    emit('a')
    expect(a).not.toHaveBeenCalled()
  })
})
