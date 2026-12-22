export const PRINT_POLL_MS = 3000

const BOTTOM_TOLERANCE_PX = 24

export const isPollActive = (isHostVisible: boolean, isDocVisible: boolean, isRunning: boolean): boolean =>
  isHostVisible && isDocVisible && isRunning

export const MODE_SETTLE_MS = 2000
export const MODE_SETTLE_TRIES = 5

export const isModeSettling = (next: string, attempt: number): boolean =>
  (next === 'print' || next === 'external') && attempt < MODE_SETTLE_TRIES

export const isTakeOverOpenable = (next: string): boolean => next !== 'external'

export const isPinnedToBottom = (scrollTop: number, clientHeight: number, scrollHeight: number): boolean =>
  scrollHeight - scrollTop - clientHeight <= BOTTOM_TOLERANCE_PX
