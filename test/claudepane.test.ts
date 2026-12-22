import { describe, it, expect } from 'vitest'
import { claudePaneMode } from '../src/renderer/src/dashboard/panel/claudepane'

const flags = { isMrCollapsed: false }

describe('claudePaneMode', () => {
  it('always shows the pane on the Work, Server and Ticket tabs', () => {
    expect(claudePaneMode('work', flags)).toBe('pane')
    expect(claudePaneMode('server', flags)).toBe('pane')
    expect(claudePaneMode('ticket', { isMrCollapsed: true })).toBe('pane')
    expect(claudePaneMode('docs', { isMrCollapsed: true })).toBe('pane')
  })

  it('shows the strip on the Work tab when Claude is minimized there', () => {
    expect(claudePaneMode('work', { isMrCollapsed: false, isWorkCollapsed: true })).toBe('strip')
    expect(claudePaneMode('server', { isMrCollapsed: false, isWorkCollapsed: true })).toBe('pane')
    expect(claudePaneMode('mr', { isMrCollapsed: false, isWorkCollapsed: true })).toBe('pane')
  })

  it('shows the pane or the strip on the MR tabs', () => {
    expect(claudePaneMode('mr', flags)).toBe('pane')
    expect(claudePaneMode('overview', flags)).toBe('pane')
    expect(claudePaneMode('changes', { isMrCollapsed: true })).toBe('strip')
  })
})
