import { describe, it, expect } from 'vitest'
import { pickDocName } from '../src/renderer/src/dashboard/tasks/taskdocs'

describe('pickDocName', () => {
  it('prefers handoff.md when nothing is selected', () => {
    expect(pickDocName(['a.md', 'handoff.md'], null)).toBe('handoff.md')
  })

  it('matches handoff case-insensitively and returns the real name', () => {
    expect(pickDocName(['a.md', 'Handoff.md'], null)).toBe('Handoff.md')
  })

  it('falls back to the first name', () => {
    expect(pickDocName(['a.md', 'b.md'], null)).toBe('a.md')
  })

  it('keeps the current name while it exists', () => {
    expect(pickDocName(['a.md', 'b.md'], 'b.md')).toBe('b.md')
  })

  it('drops a current name that is gone', () => {
    expect(pickDocName(['a.md', 'handoff.md'], 'gone.md')).toBe('handoff.md')
  })

  it('returns null for an empty list', () => {
    expect(pickDocName([], 'x.md')).toBeNull()
  })
})
