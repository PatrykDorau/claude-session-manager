import type { InboxItem } from '../../types'
import { PERMISSION_KEYS, optionKey } from './inbox'

export interface InboxOption {
  key: string
  label: string
}

const toOption = (label: string, index: number): InboxOption => ({ key: optionKey(index), label })

export const inboxQuestion = (item: InboxItem | null): string =>
  item?.question ?? item?.pendingTool?.input ?? ''

export const inboxOptions = (item: InboxItem | null): InboxOption[] => {
  if (!item?.isWritable || !item.pendingTool) return []
  if (item.reason === 'question') return item.questionOptions.map(toOption)
  return [
    { key: PERMISSION_KEYS.yes, label: 'Yes' },
    { key: PERMISSION_KEYS.no, label: 'No' }
  ]
}

export const lastReply = (
  messages: { role: 'user' | 'assistant'; text: string }[],
  limit = 600
): string => {
  const isAssistant = (m: { role: 'user' | 'assistant' }): boolean => m.role === 'assistant'
  const last = messages.findLast(isAssistant)
  const text = last?.text.trim() ?? ''
  return text.length > limit ? `${text.slice(0, limit - 1)}…` : text
}
