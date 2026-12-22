import { describe, it, expect } from 'vitest'
import { preferMain } from '../src/renderer/src/dashboard/tasks/sideruns'

const s = (id: string, isSideRun = false) => ({ id, isSideRun })

describe('preferMain', () => {
  it('drops side runs while another session exists', () => {
    expect(preferMain([s('side', true), s('main')])).toEqual([s('main')])
  })

  it('keeps a side run that is alone', () => {
    expect(preferMain([s('side', true)])).toEqual([s('side', true)])
  })

  it('keeps every session when none is a side run', () => {
    expect(preferMain([s('a'), s('b')])).toEqual([s('a'), s('b')])
  })

  it('keeps every side run when all are side runs', () => {
    expect(preferMain([s('a', true), s('b', true)])).toEqual([s('a', true), s('b', true)])
  })
})
