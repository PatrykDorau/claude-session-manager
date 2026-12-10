import { describe, it, expect } from 'vitest'
import { activeMrListView, mrListViewFlags, countActiveMrFilters } from '../src/renderer/src/dashboard/mr/mrlistview'

describe('activeMrListView', () => {
  it('is review when nothing is on', () => {
    expect(activeMrListView({ isMineMode: false, isWithSession: false, isReadyForTesting: false })).toBe('review')
  })
  it('is mine in mine mode', () => {
    expect(activeMrListView({ isMineMode: true, isWithSession: false, isReadyForTesting: false })).toBe('mine')
  })
  it('is with-session when that flag is on', () => {
    expect(activeMrListView({ isMineMode: false, isWithSession: true, isReadyForTesting: false })).toBe('with-session')
  })
  it('prefers ready over with-session, as the list renders', () => {
    expect(activeMrListView({ isMineMode: false, isWithSession: true, isReadyForTesting: true })).toBe('ready')
  })
  it('prefers with-session over mine', () => {
    expect(activeMrListView({ isMineMode: true, isWithSession: true, isReadyForTesting: false })).toBe('with-session')
  })
})

describe('mrListViewFlags', () => {
  it('review clears the other flags', () => {
    expect(mrListViewFlags('review')).toEqual({ isMineMode: false, isWithSession: false, isReadyForTesting: false })
  })
  it('mine sets only mine mode', () => {
    expect(mrListViewFlags('mine')).toEqual({ isMineMode: true, isWithSession: false, isReadyForTesting: false })
  })
  it('with-session clears ready and keeps mine mode off', () => {
    expect(mrListViewFlags('with-session')).toEqual({ isMineMode: false, isWithSession: true, isReadyForTesting: false })
  })
  it('ready clears with-session', () => {
    expect(mrListViewFlags('ready')).toEqual({ isMineMode: false, isWithSession: false, isReadyForTesting: true })
  })
})

describe('countActiveMrFilters', () => {
  const none = { isMineMode: false, isUnreviewedOnly: false, isFewApprovalsOnly: false, isTodayOnly: false }
  it('is 0 with nothing on', () => {
    expect(countActiveMrFilters(none)).toBe(0)
  })
  it('counts every active filter', () => {
    expect(countActiveMrFilters({ ...none, isUnreviewedOnly: true, isFewApprovalsOnly: true, isTodayOnly: true })).toBe(3)
  })
  it('ignores not reviewed in mine mode', () => {
    expect(countActiveMrFilters({ ...none, isMineMode: true, isUnreviewedOnly: true, isTodayOnly: true })).toBe(1)
  })
})
