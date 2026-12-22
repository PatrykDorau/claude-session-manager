export const preferMain = <T extends { isSideRun: boolean }>(sessions: T[]): T[] => {
  const isMain = (s: T): boolean => !s.isSideRun
  const main = sessions.filter(isMain)
  return main.length ? main : sessions
}
