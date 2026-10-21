import { describe, it, expect } from 'vitest'
import { jiraApiUrl, isAccepting } from '../src/main/jira'

describe('jiraApiUrl', () => {
  it('derives the issue API url from a browse base (trailing slash)', () => {
    expect(jiraApiUrl('https://jira.example.com/browse/', 'ACSHOP-8028')).toBe(
      'https://jira.example.com/rest/api/2/issue/ACSHOP-8028?fields=status,summary'
    )
  })
  it('ignores the path of the browse base, using only the origin', () => {
    expect(jiraApiUrl('https://jira.example.com/browse/ACSHOP-1', 'KAN-2')).toBe(
      'https://jira.example.com/rest/api/2/issue/KAN-2?fields=status,summary'
    )
  })
})

describe('isAccepting', () => {
  const list = 'Accepted, Done, Closed'
  it('matches case-insensitively against the list', () => {
    expect(isAccepting('Accepted', list)).toBe(true)
    expect(isAccepting('done', list)).toBe(true)
    expect(isAccepting('CLOSED', list)).toBe(true)
  })
  it('rejects non-listed and null statuses', () => {
    expect(isAccepting('In Progress', list)).toBe(false)
    expect(isAccepting(null, list)).toBe(false)
    expect(isAccepting('Done', '')).toBe(false)
  })
})
