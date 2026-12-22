import { describe, it, expect } from 'vitest'
import { filterMrs, reviewLabel, findReviewSession, findWorkSession, findAddressSession, findMineSession, mergeHint, isMergeChecking, groupMrs, mrMark, mergedLast } from '../src/renderer/src/dashboard/mr/mrs'
import type { MrRow, Session } from '../src/renderer/src/types'

describe('approvals filter and marks', () => {
  const row = (key: string, over: Partial<MrRow>): MrRow =>
    ({ key, title: 't', iid: 1, sourceBranch: 'b', ticket: null, projectName: 'p', author: 'A', approvals: 0, isApprovedByMe: false, state: 'opened', review: 'not-reviewed', ...over }) as MrRow
  const base = { query: '', project: '', author: '', isUnreviewedOnly: false, myName: null, isMineHidden: false }

  it('keeps only merge requests with fewer than 2 approvals', () => {
    const rows = [row('a', { approvals: 0 }), row('b', { approvals: 1 }), row('c', { approvals: 2 })]
    expect(filterMrs(rows, { ...base, isFewApprovalsOnly: true }).map((r) => r.key)).toEqual(['a', 'b'])
    expect(filterMrs(rows, base)).toHaveLength(3)
  })

  it('marks merged, approved by review state or by my approval, merged first', () => {
    expect(mrMark(row('a', { state: 'merged' }))).toBe('merged')
    expect(mrMark(row('a', { review: 'approved' }))).toBe('approved')
    expect(mrMark(row('a', { isApprovedByMe: true }))).toBe('approved')
    expect(mrMark(row('a', { state: 'merged', isApprovedByMe: true }))).toBe('merged')
    expect(mrMark(row('a', {}))).toBe(null)
  })

  it('moves merged merge requests to the end and keeps the rest in order', () => {
    const rows = [row('m1', { state: 'merged' }), row('a', {}), row('m2', { state: 'merged' }), row('b', {})]
    expect(mergedLast(rows).map((r) => r.key)).toEqual(['a', 'b', 'm1', 'm2'])
  })

  it('marks closed merge requests as closed, even when I approved them', () => {
    expect(mrMark(row('a', { state: 'closed', isApprovedByMe: true }))).toBe('closed')
  })

  it('moves closed merge requests below the merged ones', () => {
    const rows = [row('c1', { state: 'closed' }), row('m1', { state: 'merged' }), row('a', {})]
    expect(mergedLast(rows).map((r) => r.key)).toEqual(['a', 'm1', 'c1'])
  })
})

const mr = (over: Partial<MrRow>): MrRow => ({
  key: '7!1',
  projectId: 7,
  projectPath: 'acme/beta-fo-web',
  projectName: 'beta-fo-web',
  iid: 1,
  title: 'Fix focus',
  author: 'Anna',
  sourceBranch: 'fix/ACAPP-1-x',
  targetBranch: 'develop',
  sha: 'a',
  url: 'u',
  description: '',
  updatedAt: '2026-11-08',
  ticket: 'ACAPP-1',
  review: 'not-reviewed',
  sessionId: null,
  ...over
})

const none = { query: '', project: '', author: '', isUnreviewedOnly: false, myName: null, isMineHidden: false, isMineOnly: false }

describe('filterMrs', () => {
  const rows = [
    mr({}),
    mr({ key: '8!2', iid: 22, projectName: 'beta-fo-smarttv', author: 'Bartek', title: 'EPG', ticket: null, sourceBranch: 'feat/epg', review: 'reviewed' })
  ]
  it('keeps everything without filters', () => {
    expect(filterMrs(rows, none)).toHaveLength(2)
  })
  it('matches the query on title, iid, branch and ticket', () => {
    expect(filterMrs(rows, { ...none, query: 'epg' }).map((r) => r.key)).toEqual(['8!2'])
    expect(filterMrs(rows, { ...none, query: '22' }).map((r) => r.key)).toEqual(['8!2'])
    expect(filterMrs(rows, { ...none, query: 'acapp-1' }).map((r) => r.key)).toEqual(['7!1'])
  })
  it('filters by project, author and review state', () => {
    expect(filterMrs(rows, { ...none, project: 'beta-fo-smarttv' }).map((r) => r.key)).toEqual(['8!2'])
    expect(filterMrs(rows, { ...none, author: 'Anna' }).map((r) => r.key)).toEqual(['7!1'])
    expect(filterMrs(rows, { ...none, isUnreviewedOnly: true }).map((r) => r.key)).toEqual(['7!1'])
  })
  it('hides approved MRs together with reviewed ones under "Not reviewed"', () => {
    const list = [...rows, mr({ key: '9!3', review: 'approved' })]
    expect(filterMrs(list, { ...none, isUnreviewedOnly: true }).map((r) => r.key)).toEqual(['7!1'])
  })
})

describe('reviewLabel', () => {
  it('labels each review state', () => {
    expect(reviewLabel('new-changes')).toEqual({ label: 'new changes since your review', color: '#f0883e' })
    expect(reviewLabel('not-reviewed')).toEqual({ label: 'not reviewed', color: '#9a9a9a' })
    expect(reviewLabel('reviewed')).toEqual({ label: 'reviewed', color: '#2ea043' })
    expect(reviewLabel('approved')).toEqual({ label: 'approved by me', color: '#3dd68c' })
  })
})

describe('findReviewSession', () => {
  const sessions = [{ id: '01edb0c6-135e-4504-9c5b-833736cd2587' }, { id: 'aa' }] as Session[]
  it('finds the session by its full id or by the short agent id', () => {
    expect(findReviewSession(sessions, '01edb0c6-135e-4504-9c5b-833736cd2587')?.id).toBe(sessions[0].id)
    expect(findReviewSession(sessions, '01edb0c6')?.id).toBe(sessions[0].id)
  })
  it('finds nothing without an id', () => {
    expect(findReviewSession(sessions, null)).toBeUndefined()
  })
})

describe('mergeHint', () => {
  it('says ready when GitLab allows the merge', () => {
    expect(mergeHint('mergeable')).toEqual({ text: 'Ready to merge!', isReady: true })
  })
  it('names the blocker', () => {
    expect(mergeHint('discussions_not_resolved')).toEqual({ text: 'All threads must be resolved', isReady: false })
    expect(mergeHint('need_rebase')).toEqual({ text: 'Needs a rebase onto the target branch', isReady: false })
    expect(mergeHint('something_new')).toEqual({ text: 'GitLab: something new', isReady: false })
  })
})

describe('isMergeChecking', () => {
  it('is true while GitLab still works out whether it can merge', () => {
    expect(['checking', 'unchecked', 'preparing', 'approvals_syncing'].every(isMergeChecking)).toBe(true)
  })
  it('is false once GitLab has an answer', () => {
    expect(['mergeable', 'need_rebase', 'ci_still_running', ''].some(isMergeChecking)).toBe(false)
  })
})

describe('filterMrs — my merge requests', () => {
  it('hides merge requests I wrote when asked', () => {
    const list = [mr({ key: '7!1', author: 'Patryk Dorau' }), mr({ key: '7!2', author: 'Anna' })]
    expect(filterMrs(list, { ...none, myName: 'Patryk Dorau', isMineHidden: true }).map((r) => r.key)).toEqual(['7!2'])
    expect(filterMrs(list, { ...none, myName: 'Patryk Dorau', isMineHidden: false })).toHaveLength(2)
  })
  it('keeps everything when my name is unknown', () => {
    const list = [mr({ key: '7!1', author: 'Patryk Dorau' })]
    expect(filterMrs(list, { ...none, myName: null, isMineHidden: true })).toHaveLength(1)
  })
})

describe('groupMrs', () => {
  it('puts approved MRs in the last group', () => {
    const list = [mr({ key: '7!1', review: 'approved' }), mr({ key: '7!2', review: 'reviewed' }), mr({ key: '7!3' })]
    expect(groupMrs(list).map((g) => g.state)).toEqual(['not-reviewed', 'reviewed', 'approved'])
  })
  it('groups by review state in the order new changes, not reviewed, reviewed', () => {
    const list = [mr({ key: '7!1', review: 'reviewed' }), mr({ key: '7!2', review: 'new-changes' }), mr({ key: '7!3' })]
    expect(groupMrs(list).map((g) => [g.state, g.rows.map((r) => r.key)])).toEqual([
      ['new-changes', ['7!2']],
      ['not-reviewed', ['7!3']],
      ['reviewed', ['7!1']]
    ])
  })
})

describe('filterMrs — only mine', () => {
  it('keeps only merge requests I wrote', () => {
    const list = [mr({ key: '7!1', author: 'Patryk Dorau' }), mr({ key: '7!2', author: 'Anna' })]
    expect(filterMrs(list, { ...none, myName: 'Patryk Dorau', isMineOnly: true }).map((r) => r.key)).toEqual(['7!1'])
  })
})

describe('findWorkSession', () => {
  const s = (id: string, ticket: string | null, name: string | null, lastActive: number): Session =>
    ({ id, ticket, name, lastActive, projectPath: `C:/wt/${id}` }) as Session
  it('picks the newest session that worked on the ticket and skips explain and review sessions', () => {
    const sessions = [
      s('old', 'ACAPP-3954', 'ACAPP-3954', 1),
      s('new', 'ACAPP-3954', 'ACAPP-3954', 5),
      s('exp', 'ACAPP-3954', 'ACAPP-3954 explain', 9),
      s('rev', 'ACAPP-3954', 'MR-527', 9),
      s('other', 'ACAPP-1', 'ACAPP-1', 9)
    ]
    expect(findWorkSession(sessions, 'ACAPP-3954')?.id).toBe('new')
  })
  it('skips the session that addresses MR comments', () => {
    const sessions = [s('work', 'ACAPP-3954', 'ACAPP-3954', 1), s('cr', 'ACAPP-3954', 'ACAPP-3954-cr', 9)]
    expect(findWorkSession(sessions, 'ACAPP-3954')?.id).toBe('work')
  })
  it('skips the review-in-parts session', () => {
    const sessions = [s('work', 'ACAPP-3954', 'ACAPP-3954', 1), s('parts', 'ACAPP-3954', 'ACAPP-3954 review', 9)]
    expect(findWorkSession(sessions, 'ACAPP-3954')?.id).toBe('work')
  })
  it('finds nothing without a ticket', () => {
    expect(findWorkSession([s('a', null, null, 1)], null)).toBeUndefined()
  })
})

describe('findAddressSession and findMineSession', () => {
  const s = (id: string, name: string, lastActive: number, isLive: boolean, status = 'idle'): Session =>
    ({ id, ticket: 'ACAPP-3954', name, lastActive, isLive, status, projectPath: `C:/wt/${id}` }) as Session
  const row = { ticket: 'ACAPP-3954', iid: 527 }

  it('finds the newest comments session by name', () => {
    const sessions = [s('a', 'ACAPP-3954-cr', 1, false), s('b', 'ACAPP-3954-cr', 5, false), s('w', 'ACAPP-3954', 9, true)]
    expect(findAddressSession(sessions, row)?.id).toBe('b')
  })

  it('names the comments session after the MR when there is no ticket', () => {
    const sessions = [{ ...s('m', 'MR-527-cr', 1, true), ticket: null } as Session]
    expect(findAddressSession(sessions, { ticket: null, iid: 527 })?.id).toBe('m')
  })

  it('prefers a waiting session, then a live comments session, then the work session', () => {
    const work = s('w', 'ACAPP-3954', 5, true, 'working')
    const cr = s('c', 'ACAPP-3954-cr', 9, true, 'working')
    expect(findMineSession([work, cr], row)?.id).toBe('c')
    expect(findMineSession([{ ...work, status: 'waiting' } as Session, cr], row)?.id).toBe('w')
    expect(findMineSession([work, { ...cr, isLive: false } as Session], row)?.id).toBe('w')
  })

  it('falls back to the stored MR session id when nothing matches by name', () => {
    const stored = s('stored-id-1', 'other', 1, true)
    const bare = { ticket: null, iid: 527 }
    expect(findMineSession([stored], { ...bare, sessionId: 'stored-id-1' })?.id).toBe('stored-id-1')
    expect(findMineSession([stored], { ...bare, sessionId: 'stored-' })?.id).toBe('stored-id-1')
    expect(findMineSession([stored], { ...bare, sessionId: null })).toBeUndefined()
  })
})
