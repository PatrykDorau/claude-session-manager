import { describe, it, expect } from 'vitest'
import {
  inboxOptions,
  inboxQuestion,
  lastReply
} from '../src/renderer/src/dashboard/sessions/inboxanswer'
import type { InboxItem } from '../src/renderer/src/types'

const item = (over: Partial<InboxItem>): InboxItem => ({
  reason: 'question',
  pendingTool: { name: 'AskUserQuestion', input: 'Continue?', toolUseId: 't1' },
  isOpaqueRequest: false,
  question: 'Continue?',
  questionOptions: ['Tak', 'Nie'],
  messages: [],
  isWritable: true,
  ...over
})

describe('inboxOptions', () => {
  it('keys question options from 1', () => {
    expect(inboxOptions(item({}))).toEqual([
      { key: '1', label: 'Tak' },
      { key: '2', label: 'Nie' }
    ])
  })
  it('offers yes and no for a permission', () => {
    const options = inboxOptions(item({ reason: 'permission', question: null }))
    expect(options.map((o) => o.key)).toEqual(['1', '3'])
  })
  it('is empty when not writable or null', () => {
    expect(inboxOptions(item({ isWritable: false }))).toEqual([])
    expect(inboxOptions(null)).toEqual([])
  })
})

describe('inboxQuestion', () => {
  it('prefers the question, falls back to the tool input', () => {
    expect(inboxQuestion(item({}))).toBe('Continue?')
    expect(inboxQuestion(item({ question: null }))).toBe('Continue?')
    expect(inboxQuestion(null)).toBe('')
  })
})

describe('lastReply', () => {
  it('picks the last assistant message', () => {
    const messages = [
      { role: 'assistant' as const, text: 'first' },
      { role: 'user' as const, text: 'q' },
      { role: 'assistant' as const, text: ' second ' },
      { role: 'user' as const, text: 'q2' }
    ]
    expect(lastReply(messages)).toBe('second')
  })
  it('returns empty when no assistant message', () => {
    expect(lastReply([{ role: 'user', text: 'q' }])).toBe('')
  })
  it('cuts long text to the limit with an ellipsis', () => {
    const out = lastReply([{ role: 'assistant', text: 'a'.repeat(700) }])
    expect(out).toHaveLength(600)
    expect(out.endsWith('…')).toBe(true)
  })
})
