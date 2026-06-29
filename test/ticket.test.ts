import { describe, it, expect } from 'vitest'
import { extractTicket } from '../src/main/ticket'

describe('extractTicket', () => {
  it('pulls ticket from a branch name', () => {
    expect(extractTicket('fix/ACSHOP-8028-next-episode', null)).toBe('ACSHOP-8028')
  })
  it('falls back to the first prompt', () => {
    expect(extractTicket('develop', 'please look at ACKAN-12 today')).toBe('ACKAN-12')
  })
  it('prefers the branch over the prompt', () => {
    expect(extractTicket('feat/ACSHOP-1-a', 'mentions ACKAN-999')).toBe('ACSHOP-1')
  })
  it('returns null when nothing matches', () => {
    expect(extractTicket('develop', 'no ticket here')).toBe(null)
    expect(extractTicket(null, null)).toBe(null)
  })
})
