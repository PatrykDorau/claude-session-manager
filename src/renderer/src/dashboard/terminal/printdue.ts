const listeners = new Map<string, Set<() => void>>()
let isRegistered = false

const runListener = (cb: () => void): void => cb()
const notifyDue = (id: string): void => {
  listeners.get(id)?.forEach(runListener)
}

export const subscribePrintDue = (id: string, cb: () => void): (() => void) => {
  if (!isRegistered) {
    isRegistered = true
    window.api.onPrintTakeOverDue(notifyDue)
  }
  const set = listeners.get(id) ?? new Set<() => void>()
  set.add(cb)
  listeners.set(id, set)
  const unsubscribe = (): void => {
    set.delete(cb)
    if (!set.size) listeners.delete(id)
  }
  return unsubscribe
}
