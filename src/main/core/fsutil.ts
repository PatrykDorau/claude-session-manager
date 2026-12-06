import { readFileSync, readdirSync } from 'node:fs'

/** File contents as UTF-8, or null when the file can't be read. */
export const readText = (file: string): string | null => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}

/** Directory entry names, or an empty list when the directory can't be read. */
export const listDir = (dir: string): string[] => {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}
