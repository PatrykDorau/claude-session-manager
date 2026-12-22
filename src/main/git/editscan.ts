import { open, type FileHandle } from 'fs/promises'
import { editedPathsOf } from './ticketrepos'

interface FileState {
  offset: number
  paths: Set<string>
}

const NEWLINE = 0x0a
const TOOL_USE_MARK = '"tool_use"'
const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024

const yieldToLoop = (): Promise<void> => new Promise<void>(setImmediate)

const collectPaths = (line: string, paths: Set<string>): void => {
  if (!line.includes(TOOL_USE_MARK)) return
  const addPath = (path: string): void => {
    paths.add(path)
  }
  try {
    editedPathsOf(JSON.parse(line)).forEach(addPath)
  } catch {
    return
  }
}

const sizeOf = async (handle: FileHandle): Promise<number> => (await handle.stat()).size

export const createEditScanner = (
  chunkBytes = DEFAULT_CHUNK_BYTES
): { scan: (file: string) => Promise<string[]> } => {
  const states = new Map<string, FileState>()
  const queues = new Map<string, Promise<unknown>>()

  const readLines = async (handle: FileHandle, state: FileState, size: number): Promise<void> => {
    const collectLine = (line: string): void => collectPaths(line, state.paths)
    let carry = Buffer.alloc(0)
    let position = state.offset
    while (position < size) {
      const buffer = Buffer.alloc(Math.min(chunkBytes, size - position))
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position)
      if (bytesRead === 0) return
      position += bytesRead
      const data = Buffer.concat([carry, buffer.subarray(0, bytesRead)])
      const end = data.lastIndexOf(NEWLINE)
      if (end < 0) {
        carry = data
        continue
      }
      data.subarray(0, end).toString('utf8').split('\n').forEach(collectLine)
      state.offset += end + 1
      carry = data.subarray(end + 1)
      if (position < size) await yieldToLoop()
    }
  }

  const scanNow = async (file: string): Promise<string[]> => {
    let state = states.get(file)
    if (!state) {
      state = { offset: 0, paths: new Set() }
      states.set(file, state)
    }
    let handle: FileHandle | undefined
    try {
      handle = await open(file, 'r')
      const size = await sizeOf(handle)
      if (size < state.offset) {
        state.offset = 0
        state.paths = new Set()
      }
      await readLines(handle, state, size)
    } catch {
      return [...state.paths]
    } finally {
      await handle?.close()
    }
    return [...state.paths]
  }

  const ignoreError = (): undefined => undefined

  const scan = (file: string): Promise<string[]> => {
    const previous = queues.get(file) ?? Promise.resolve()
    const runScan = (): Promise<string[]> => scanNow(file)
    const next = previous.then(runScan)
    queues.set(file, next.catch(ignoreError))
    return next
  }

  return { scan }
}
