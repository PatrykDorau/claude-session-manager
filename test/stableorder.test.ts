import { describe, it, expect } from 'vitest'
import { stableOrder, STATUS_PILL } from '../src/renderer/src/dashboard/panel/stableorder'

describe('stableOrder', () => {
  it('keeps saved ids that are still present in saved order, then new ids in input order', () => {
    expect(stableOrder(['c', 'a', 'd'], ['a', 'b', 'c'])).toEqual(['a', 'c', 'd'])
  })

  it('returns the input order when nothing is saved', () => {
    expect(stableOrder(['x'], [])).toEqual(['x'])
  })
})

describe('STATUS_PILL', () => {
  it('labels every section', () => {
    expect(STATUS_PILL).toEqual({
      'needs-input': 'needs you',
      'turn-done': 'turn finished',
      working: 'working',
      'new-cr': 'new CR',
      idle: 'idle'
    })
  })
})
