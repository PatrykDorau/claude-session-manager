export type MrListView = 'review' | 'mine' | 'with-session' | 'ready'

export interface MrListViewFlags {
  isMineMode: boolean
  isWithSession: boolean
  isReadyForTesting: boolean
}

export interface MrListFilterFlags {
  isMineMode: boolean
  isUnreviewedOnly: boolean
  isFewApprovalsOnly: boolean
  isTodayOnly: boolean
}

export const activeMrListView = (flags: MrListViewFlags): MrListView => {
  if (flags.isReadyForTesting) return 'ready'
  if (flags.isWithSession) return 'with-session'
  return flags.isMineMode ? 'mine' : 'review'
}

export const mrListViewFlags = (view: MrListView): MrListViewFlags => ({
  isMineMode: view === 'mine',
  isWithSession: view === 'with-session',
  isReadyForTesting: view === 'ready'
})

export const countActiveMrFilters = (flags: MrListFilterFlags): number =>
  [!flags.isMineMode && flags.isUnreviewedOnly, flags.isFewApprovalsOnly, flags.isTodayOnly].filter(Boolean).length
