import { describe, expect, it } from 'vitest'
import { commitKey, entryLabel, isBackKey, isEditableTarget, isForwardKey, parseCommitKey, popEntry, pushEntry, recordNav, takeForward, type NavEntry } from '../src/renderer/src/dashboard/navhistory'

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
  it('round-trips commit keys', () => {
    expect(parseCommitKey(commitKey('C:\\r\\a', 'abc1234'))).toEqual({ repo: 'C:\\r\\a', sha: 'abc1234' })
    expect(parseCommitKey(commitKey('C:\\u@x\\r', 'abc1234'))).toEqual({ repo: 'C:\\u@x\\r', sha: 'abc1234' })
    expect(parseCommitKey('nope')).toBeNull()
  })
  it('dedupes equal commit entries', () => {
    const entry = { kind: 'commit', key: commitKey('C:\\r\\a', 'abc1234') } as const
    expect(pushEntry(pushEntry([], entry), { ...entry })).toEqual([entry])
  })
  it('detects editable targets', () => {
    expect(isEditableTarget({ tagName: 'INPUT' })).toBe(true)
    expect(isEditableTarget({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isEditableTarget({ tagName: 'SELECT' })).toBe(true)
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: false })).toBe(false)
    expect(isEditableTarget(null)).toBe(false)
  })

  it('labels commit entries as repo folder and short sha', () => {
    expect(entryLabel({ kind: 'commit', key: commitKey('C:\\Projekty\\app\\', 'abcdef1234567') })).toBe('app@abcdef1')
    expect(entryLabel({ kind: 'commit', key: commitKey('/home/u/app', 'abcdef1234567') })).toBe('app@abcdef1')
    expect(entryLabel({ kind: 'commit', key: 'garbage' })).toBe('garbage')
  })

  it('leaves ticket and mr labels unchanged', () => {
    expect(entryLabel(a)).toBe('A-1')
    expect(entryLabel(b)).toBe('g/p!5')
  })

  it('detects the forward key', () => {
    const ev = { key: 'ArrowRight', altKey: true, ctrlKey: false, shiftKey: false, metaKey: false }
    expect(isForwardKey(ev, false)).toBe(true)
    expect(isForwardKey(ev, true)).toBe(false)
    expect(isForwardKey({ ...ev, ctrlKey: true }, false)).toBe(false)
    expect(isForwardKey({ ...ev, key: 'ArrowLeft' }, false)).toBe(false)
  })

  it('takes the first live entry from the top of the forward stack', () => {
    expect(takeForward([a, b], () => true)).toEqual({ entry: b, forward: [a] })
    expect(takeForward([a, b], (e) => e !== b)).toEqual({ entry: a, forward: [] })
    const dead = [a]
    expect(takeForward(dead, () => false)).toEqual({ entry: null, forward: [a] })
    expect(takeForward(dead, () => false).forward).toBe(dead)
    expect(takeForward([], () => true)).toEqual({ entry: null, forward: [] })
  })

  it('clears forward only when a new entry is recorded', () => {
    const c = { kind: 'commit', key: 'r@abc' } as const
    expect(recordNav([a], [b], c)).toEqual({ history: [a, c], forward: [] })
    expect(recordNav([a], [b], a)).toEqual({ history: [a], forward: [b] })
  })
})
