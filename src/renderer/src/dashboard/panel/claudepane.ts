export type ClaudePaneTab = 'work' | 'mr' | 'overview' | 'changes' | 'server' | 'ticket' | 'docs'

export type ClaudePaneMode = 'pane' | 'strip' | 'hidden'

export interface ClaudePaneFlags {
  isMrCollapsed: boolean
  isWorkCollapsed?: boolean
}

export const claudePaneMode = (tab: ClaudePaneTab, flags: ClaudePaneFlags): ClaudePaneMode => {
  if (tab === 'work') return flags.isWorkCollapsed ? 'strip' : 'pane'
  if (tab === 'server' || tab === 'ticket' || tab === 'docs') return 'pane'
  return flags.isMrCollapsed ? 'strip' : 'pane'
}
