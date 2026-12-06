import type { ReviewDoc, ReviewPart } from '../../types'

export interface PartProgress {
  head: string
  updatedAt: number
  reviewed: number[]
  remarks: Record<number, string>
}

export const progressKey = (doc: ReviewDoc): string => `dash.parts.${doc.key}.${doc.branch}`

export const toggleReviewed = (p: PartProgress, index: number): PartProgress => ({
  ...p,
  reviewed: p.reviewed.includes(index) ? p.reviewed.filter((i) => i !== index) : [...p.reviewed, index].sort((a, b) => a - b)
})

export const setRemark = (p: PartProgress, index: number, text: string): PartProgress => {
  const remarks = { ...p.remarks }
  if (text.trim()) remarks[index] = text
  else delete remarks[index]
  return { ...p, remarks }
}

export const clearSent = (p: PartProgress, sent: PartProgress): PartProgress => ({
  ...p,
  remarks: Object.fromEntries(Object.entries(p.remarks).filter(([i, text]) => sent.remarks[Number(i)] !== text))
})

export const isSameHead =(a: string, b: string): boolean => !!a && !!b && (a.startsWith(b) || b.startsWith(a))

export const staleReason = (doc: ReviewDoc, files: { path: string }[], currentHead: string | null): 'moved' | 'files' | null => {
  const paths = new Set(files.map((f) => f.path))
  if (currentHead && !isSameHead(doc.head, currentHead)) return 'moved'
  return doc.parts.some((part) => part.hunks.some((h) => !paths.has(h.file))) ? 'files' : null
}

export const isStale = (doc: ReviewDoc, files: { path: string }[], currentHead: string | null): boolean => staleReason(doc, files, currentHead) !== null

export const remarkedParts = (doc: ReviewDoc, p: PartProgress): { index: number; part: ReviewPart; text: string }[] =>
  doc.parts.flatMap((part, index) => {
    const text = p.remarks[index]?.trim()
    return text ? [{ index, part, text }] : []
  })

export const remarksPrompt = (doc: ReviewDoc, p: PartProgress, stamp: string): string =>
  [
    `Review remarks to address (${stamp}):`,
    ...remarkedParts(doc, p).map(({ index, part, text }) => {
      const first = part.hunks[0]
      return `Part ${index + 1} "${part.title}" (${first.file}:${first.start}-${first.end}): ${text}`
    }),
    'Answer each remark in its own section that starts with "Part N:", using the part numbers above.'
  ].join('\n')

export interface RemarkEntry {
  sentAt: number
  sessionId: string | null
  firstLine: string
  parts: { number: number; title: string; text: string }[]
  answer: string | null
}

const HISTORY_LIMIT = 50

export const historyKey = (doc: ReviewDoc): string => `dash.parts.history.${doc.key}.${doc.branch}`

export const remarkEntry = (doc: ReviewDoc, p: PartProgress, prompt: string, sessionId: string | null, sentAt: number): RemarkEntry => ({
  sentAt,
  sessionId,
  firstLine: prompt.split('\n')[0],
  parts: remarkedParts(doc, p).map(({ index, part, text }) => ({ number: index + 1, title: part.title, text })),
  answer: null
})

export const restoreHistory = (raw: string | null): RemarkEntry[] => {
  try {
    const saved: unknown = raw ? JSON.parse(raw) : null
    return Array.isArray(saved) ? (saved as RemarkEntry[]) : []
  } catch {
    return []
  }
}

export const addEntry = (history: RemarkEntry[], entry: RemarkEntry): RemarkEntry[] => [entry, ...history].slice(0, HISTORY_LIMIT)

export const replyAfter = (messages: { role: 'user' | 'assistant'; text: string }[], firstLine: string): string | null => {
  const start = messages.findLastIndex((m) => m.role === 'user' && m.text.includes(firstLine))
  if (start === -1) return null
  const next = messages.findIndex((m, i) => i > start && m.role === 'user')
  const texts = messages.slice(start + 1, next === -1 ? undefined : next).map((m) => m.text.trim())
  return texts.length ? texts.join('\n\n') : null
}

const partHeader = (line: string): number | null => {
  const match = /^\s*(?:#+\s*|\*\*)?Part\s+(\d+)\b/.exec(line)
  return match ? Number(match[1]) : null
}

export const partAnswer = (answer: string, number: number): string => {
  const lines = answer.split('\n')
  const start = lines.findIndex((line) => partHeader(line) === number)
  if (start === -1) return answer.trim()
  const end = lines.findIndex((line, i) => i > start && partHeader(line) !== null)
  return lines.slice(start, end === -1 ? undefined : end).join('\n').trim()
}

export const entriesFor = (history: RemarkEntry[], title: string): { entry: RemarkEntry; part: RemarkEntry['parts'][number] }[] =>
  history.flatMap((entry) => {
    const part = entry.parts.find((p) => p.title === title)
    return part ? [{ entry, part }] : []
  })

export const remarkDrafts = (doc: ReviewDoc, p: PartProgress): { body: string; path: string; line: number }[] =>
  remarkedParts(doc, p).map(({ part, text }) => ({ body: text, path: part.hunks[0].file, line: part.hunks[0].start }))

export const restoreProgress = (doc: ReviewDoc & { updatedAt: number }, raw: string | null): PartProgress => {
  const fresh: PartProgress = { head: doc.head, updatedAt: doc.updatedAt, reviewed: [], remarks: {} }
  try {
    const saved = raw ? (JSON.parse(raw) as Partial<PartProgress>) : null
    if (!saved || saved.head !== doc.head || saved.updatedAt !== doc.updatedAt) return fresh
    return { ...fresh, reviewed: Array.isArray(saved.reviewed) ? saved.reviewed : [], remarks: saved.remarks ?? {} }
  } catch {
    return fresh
  }
}
