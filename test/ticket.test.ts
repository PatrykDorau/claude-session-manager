import { describe, it, expect } from 'vitest'
import { branchTicket, findTicket } from '../src/main/tasks/ticket'

describe('branchTicket', () => {
  it('pulls a ticket from a branch name', () => {
    expect(branchTicket('fix/ACSHOP-8028-next-episode')).toBe('ACSHOP-8028')
  })
  it('is null when the branch has no ticket', () => {
    expect(branchTicket('develop')).toBe(null)
    expect(branchTicket(null)).toBe(null)
  })
})

describe('findTicket', () => {
  it('skips denylisted look-alikes and returns the real ticket', () => {
    expect(findTicket('fix UTF-8 bug in ACSHOP-1234', [])).toBe('ACSHOP-1234')
  })
  it('is null when only look-alikes are present', () => {
    expect(findTicket('SHA-256 only', [])).toBe(null)
    expect(findTicket('ISO-8601 and CVE-2024', [])).toBe(null)
  })
  it('ignores codes that are segments of a Windows path', () => {
    expect(findTicket('see C:\\Users\\dev\\Desktop then ACSHOP-5', [])).toBe('ACSHOP-5')
    expect(findTicket('cd C:\\Users\\dev', [])).toBe(null)
  })
  it('ignores codes inside a forward-slash path but keeps Jira URLs', () => {
    expect(findTicket('file:///C:/Users/dev/Downloads/x.md', [])).toBe(null)
    expect(findTicket('https://jira.example.com/browse/ACSHOP-8', [])).toBe('ACSHOP-8')
  })
  it('restricts to configured prefixes', () => {
    expect(findTicket('ABC-1 ACSHOP-2', ['AC'])).toBe('ACSHOP-2')
  })
  it('is null for empty input', () => {
    expect(findTicket(null, [])).toBe(null)
    expect(findTicket('just a question', [])).toBe(null)
  })
})
