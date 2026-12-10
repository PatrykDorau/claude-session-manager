import { describe, expect, it } from 'vitest'
import { isBackKey, isEditableTarget, popEntry, pushEntry, type NavEntry } from '../src/renderer/src/dashboard/navhistory'

const a = { kind: 'ticket', key: 'A-1' } as const
const b = { kind: 'mr', key: 'g/p!5' } as const

describe('navhistory', () => {
  it('pushes, skips repeats and caps at 50', () => {
    expect(pushEntry(pushEntry([], a), a)).toEqual([a])
    const many = Array.from({ length: 60 }, (_v, i) => ({ kind: 'ticket' as const, key: `T-${i}` })).reduce(pushEntry, [] as NavEntry[])
    expect(many).toHaveLength(50)
    expect(many[49].key).toBe('T-59')
  })
  it('pops to the previous live entry', () => {
    const c = { kind: 'ticket', key: 'C-3' } as const
    expect(popEntry([a, b, c], (e) => e.key !== 'g/p!5')).toEqual({ entry: a, history: [a] })
    expect(popEntry([a], () => true)).toEqual({ entry: null, history: [a] })
  })
  it('keeps the last entry when the current view is not an entry', () => {
    expect(popEntry([a, b], () => true, false)).toEqual({ entry: b, history: [a, b] })
    expect(popEntry([a, b], (e) => e.key !== 'g/p!5', false)).toEqual({ entry: a, history: [a] })
    expect(popEntry([], () => true, false)).toEqual({ entry: null, history: [] })
  })
  it('treats Alt+Left as back only outside the terminal', () => {
    const ev = { key: 'ArrowLeft', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false }
    expect(isBackKey(ev, false)).toBe(true)
    expect(isBackKey(ev, true)).toBe(false)
    expect(isBackKey({ ...ev, ctrlKey: true }, false)).toBe(false)
  })
  it('detects editable targets', () => {
    expect(isEditableTarget({ tagName: 'INPUT' })).toBe(true)
    expect(isEditableTarget({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isEditableTarget({ tagName: 'SELECT' })).toBe(true)
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: false })).toBe(false)
    expect(isEditableTarget(null)).toBe(false)
  })
})
