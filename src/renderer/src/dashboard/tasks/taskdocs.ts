const isHandoffName = (name: string): boolean => name.toLowerCase() === 'handoff.md'

export const pickDocName = (names: string[], current: string | null): string | null => {
  if (current && names.includes(current)) return current
  return names.find(isHandoffName) ?? names[0] ?? null
}
