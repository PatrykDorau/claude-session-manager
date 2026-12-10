import type { SectionKey } from './commandpanel'

export const STATUS_PILL: Record<SectionKey, string> = {
  'needs-input': 'needs you',
  'turn-done': 'turn finished',
  working: 'working',
  'new-cr': 'new CR',
  idle: 'idle'
}

export const stableOrder = (ids: string[], saved: string[]): string[] => {
  const present = new Set(ids)
  const isPresent = (id: string): boolean => present.has(id)
  const kept = saved.filter(isPresent)
  const known = new Set(kept)
  const isNew = (id: string): boolean => !known.has(id)
  return [...kept, ...ids.filter(isNew)]
}
