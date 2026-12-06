import { describe, it, expect } from 'vitest'
import { cpuPercent, ramPercent, parseGpuLine } from '../src/main/core/sysstats'

const times = (
  user: number,
  idle: number
): { times: { user: number; nice: number; sys: number; idle: number; irq: number } } => ({
  times: { user, nice: 0, sys: 0, idle, irq: 0 }
})

describe('cpuPercent', () => {
  it('returns the busy share of the time between two samples', () => {
    expect(cpuPercent([times(100, 100), times(100, 100)], [times(150, 150), times(130, 170)])).toBe(
      40
    )
  })

  it('returns 0 when no time passed', () => {
    expect(cpuPercent([times(100, 100)], [times(100, 100)])).toBe(0)
  })
})

describe('ramPercent', () => {
  it('returns the used share of memory', () => {
    expect(ramPercent(16, 4)).toBe(75)
  })
})

describe('parseGpuLine', () => {
  it('reads a rounded percentage and clamps it to 100', () => {
    expect(parseGpuLine('12')).toBe(12)
    expect(parseGpuLine(' 140 \r')).toBe(100)
  })

  it('ignores lines that are not numbers', () => {
    expect(parseGpuLine('Get-Counter : error')).toBeNull()
    expect(parseGpuLine('')).toBeNull()
  })
})
