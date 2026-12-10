export const RECONNECT_LIMIT_MS = 20_000

const RECONNECT_MARK = 'Reconnecting to '
const ANSI_ESCAPE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, 'g')

export const nextReconnectingSince = (
  chunk: string,
  since: number | null,
  now: number
): number | null => {
  const markAt = chunk.lastIndexOf(RECONNECT_MARK)
  if (markAt === -1) return null
  const lineEnd = chunk.indexOf('\n', markAt)
  const after = lineEnd === -1 ? '' : chunk.slice(lineEnd + 1)
  if (after.replace(ANSI_ESCAPE, '').trim() !== '') return null
  return since ?? now
}
