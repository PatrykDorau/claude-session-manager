import { describe, it, expect } from 'vitest'
import {
  progressKey,
  toggleReviewed,
  setRemark,
  isStale,
  staleReason,
  remarksPrompt,
  remarkDrafts,
  restoreProgress,
  remarkEntry,
  historyKey,
  restoreHistory,
  addEntry,
  replyAfter,
  partAnswer,
  entriesFor,
  clearSent,
  type PartProgress,
  type RemarkEntry
} from '../src/renderer/src/dashboard/code/reviewparts'
import type { ReviewDoc } from '../src/renderer/src/types'

const doc: ReviewDoc = {
  key: 'ACSHOP-1',
  source: 'branch',
  mrIid: null,
  branch: 'feat/ACSHOP-1-x',
  base: 'a1',
  head: 'b2',
  parts: [
    { title: 'Store', why: 'w1', check: 'c1', hunks: [{ file: 'src/store.ts', start: 10, end: 20 }] },
    {
      title: 'View',
      why: 'w2',
      check: 'c2',
      hunks: [
        { file: 'src/View.vue', start: 5, end: 9 },
        { file: 'src/other.ts', start: 1, end: 3 }
      ]
    }
  ]
}

const empty: PartProgress = { head: 'b2', updatedAt: 100, reviewed: [], remarks: {} }
const file = { ...doc, updatedAt: 100 }
const allFiles = [{ path: 'src/store.ts' }, { path: 'src/View.vue' }, { path: 'src/other.ts' }]

describe('progressKey', () => {
  it('keys progress by ticket and branch', () => {
    expect(progressKey(doc)).toBe('dash.parts.ACSHOP-1.feat/ACSHOP-1-x')
  })
})

describe('toggleReviewed', () => {
  it('adds a part, then removes it', () => {
    const marked = toggleReviewed(empty, 1)
    expect(marked.reviewed).toEqual([1])
    expect(toggleReviewed(marked, 1).reviewed).toEqual([])
  })
})

describe('setRemark', () => {
  it('stores a remark and removes it when the text is blank', () => {
    const noted = setRemark(empty, 0, 'Rename this')
    expect(noted.remarks).toEqual({ 0: 'Rename this' })
    expect(setRemark(noted, 0, '  ').remarks).toEqual({})
  })
})

describe('isStale', () => {
  it('is true when a hunk file is not in the change list', () => {
    expect(isStale(doc, [{ path: 'src/store.ts' }, { path: 'src/View.vue' }], null)).toBe(true)
  })
  it('is false when every hunk file is in the change list and the head is unknown', () => {
    expect(isStale(doc, allFiles, null)).toBe(false)
  })
  it('is true when a new commit moved the head', () => {
    expect(isStale(doc, allFiles, 'c3')).toBe(true)
  })
  it('is false when the current head matches, also as a short or full sha', () => {
    expect(isStale({ ...doc, head: 'b2c4d5' }, allFiles, 'b2c4d5e6f7')).toBe(false)
    expect(isStale({ ...doc, head: 'b2c4d5e6f7' }, allFiles, 'b2c4d5')).toBe(false)
  })
})

describe('staleReason', () => {
  it('is moved when a new commit moved the head', () => {
    expect(staleReason(doc, allFiles, 'c3')).toBe('moved')
  })
  it('is moved before files when both apply', () => {
    expect(staleReason(doc, [{ path: 'src/store.ts' }], 'c3')).toBe('moved')
  })
  it('is files when a hunk file left the diff but the head is the same', () => {
    expect(staleReason(doc, [{ path: 'src/store.ts' }], null)).toBe('files')
  })
  it('is null when nothing changed', () => {
    expect(staleReason(doc, allFiles, null)).toBeNull()
  })
})

const INSTRUCTION = 'Answer each remark in its own section that starts with "Part N:", using the part numbers above.'

describe('remarksPrompt', () => {
  it('lists each remark with its part, title and lines, stamped and asking for sections', () => {
    expect(remarksPrompt(doc, setRemark(empty, 1, 'Split this component'), '2026-11-30 12:00')).toBe(
      `Review remarks to address (2026-11-30 12:00):\nPart 2 "View" (src/View.vue:5-9): Split this component\n${INSTRUCTION}`
    )
  })
})

describe('remarkEntry', () => {
  it('records each remarked part with its number, title and trimmed text', () => {
    const p = setRemark(setRemark(empty, 0, ' Rename '), 1, 'Split')
    const prompt = remarksPrompt(doc, p, 'S')
    expect(remarkEntry(doc, p, prompt, 'abc', 7)).toEqual({
      sentAt: 7,
      sessionId: 'abc',
      firstLine: 'Review remarks to address (S):',
      parts: [
        { number: 1, title: 'Store', text: 'Rename' },
        { number: 2, title: 'View', text: 'Split' }
      ],
      answer: null
    })
  })
})

const entry = (sentAt: number, title = 'Store'): RemarkEntry => ({ sentAt, sessionId: null, firstLine: `L${sentAt}`, parts: [{ number: 1, title, text: 't' }], answer: null })

describe('historyKey', () => {
  it('keys history by ticket and branch, apart from progress', () => {
    expect(historyKey(doc)).toBe('dash.parts.history.ACSHOP-1.feat/ACSHOP-1-x')
  })
})

describe('restoreHistory', () => {
  it('is empty for nothing, garbage or a non-array', () => {
    expect(restoreHistory(null)).toEqual([])
    expect(restoreHistory('x')).toEqual([])
    expect(restoreHistory('{}')).toEqual([])
  })
  it('keeps a stored list', () => {
    expect(restoreHistory(JSON.stringify([entry(1)]))).toEqual([entry(1)])
  })
})

describe('addEntry', () => {
  it('puts the new entry first and keeps at most 50', () => {
    const many = Array.from({ length: 50 }, (_, i) => entry(i))
    const next = addEntry(many, entry(99))
    expect(next).toHaveLength(50)
    expect(next[0]).toEqual(entry(99))
    expect(next[49]).toEqual(entry(48))
  })
})

describe('replyAfter', () => {
  const messages: { role: 'user' | 'assistant'; text: string }[] = [
    { role: 'user', text: 'Review remarks to address (A):\nPart 1' },
    { role: 'assistant', text: 'a1' },
    { role: 'assistant', text: 'a2' },
    { role: 'user', text: 'Review remarks to address (B):\nPart 1' },
    { role: 'assistant', text: 'b1' }
  ]
  it('joins the assistant texts after its own prompt up to the next user message', () => {
    expect(replyAfter(messages, 'Review remarks to address (A):')).toBe('a1\n\na2')
    expect(replyAfter(messages, 'Review remarks to address (B):')).toBe('b1')
  })
  it('is null when the prompt is missing or nothing answered it yet', () => {
    expect(replyAfter(messages, 'Review remarks to address (C):')).toBeNull()
    expect(replyAfter(messages.slice(0, 1), 'Review remarks to address (A):')).toBeNull()
  })
})

describe('partAnswer', () => {
  const answer = 'Part 1: ok\nmore\n**Part 2:** fixed\n## Part 3\nnope'
  it('cuts the section of the part, also with markdown headers', () => {
    expect(partAnswer(answer, 2)).toBe('**Part 2:** fixed')
    expect(partAnswer(answer, 1)).toBe('Part 1: ok\nmore')
  })
  it('falls back to the whole answer when the part has no section', () => {
    expect(partAnswer(` ${answer} `, 4)).toBe(answer)
  })
  it('does not take Part 10 for Part 1', () => {
    expect(partAnswer('Part 10: x\nPart 1: y', 1)).toBe('Part 1: y')
  })
})

describe('entriesFor', () => {
  it('returns entries with a part of exactly this title, with that part', () => {
    const history = [entry(2, 'View'), entry(1, 'Store')]
    expect(entriesFor(history, 'Store')).toEqual([{ entry: history[1], part: history[1].parts[0] }])
    expect(entriesFor(history, 'Stor')).toEqual([])
  })
})

describe('clearSent', () => {
  it('drops only the remarks that are still exactly as sent, keeping ones typed or edited during the send', () => {
    const sent = setRemark(setRemark(empty, 0, 'a'), 1, 'b')
    const now = setRemark(setRemark(sent, 1, 'b edited'), 2, 'new')
    expect(clearSent(now, sent).remarks).toEqual({ 1: 'b edited', 2: 'new' })
  })
})

describe('remarkDrafts', () => {
  it('anchors each remark at the first hunk start of its part', () => {
    expect(remarkDrafts(doc, setRemark(empty, 1, 'Split this component'))).toEqual([
      { body: 'Split this component', path: 'src/View.vue', line: 5 }
    ])
  })
})

describe('restoreProgress', () => {
  it('keeps the remarks after a JSON round-trip through storage', () => {
    const saved = toggleReviewed(setRemark(empty, 0, 'Rename this'), 1)
    expect(restoreProgress(file, JSON.stringify(saved))).toEqual({ head: 'b2', updatedAt: 100, reviewed: [1], remarks: { 0: 'Rename this' } })
  })
  it('starts over when the saved head differs from the doc head', () => {
    const saved = { head: 'old', updatedAt: 100, reviewed: [0], remarks: { 0: 'x' } }
    expect(restoreProgress(file, JSON.stringify(saved))).toEqual(empty)
  })
  it('starts over when the parts were regenerated on the same head', () => {
    const saved = { head: 'b2', updatedAt: 50, reviewed: [0], remarks: { 0: 'x' } }
    expect(restoreProgress(file, JSON.stringify(saved))).toEqual(empty)
  })
  it('starts over when nothing or garbage is stored', () => {
    expect(restoreProgress(file, null)).toEqual(empty)
    expect(restoreProgress(file, '{oops')).toEqual(empty)
  })
})
