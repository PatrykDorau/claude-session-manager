import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createEditScanner } from '../src/main/git/editscan'

const toolLine = (name: string, path: string): string =>
  JSON.stringify({
    message: { content: [{ type: 'tool_use', name, input: { file_path: path } }] }
  })

describe('createEditScanner', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'editscan-'))
    file = join(dir, 't.jsonl')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('returns edited paths and ignores reads', async () => {
    writeFileSync(file, toolLine('Edit', 'C:/r/a.ts') + '\n' + toolLine('Read', 'C:/r/x.ts') + '\n')
    const scanner = createEditScanner()
    expect(await scanner.scan(file)).toEqual(['C:/r/a.ts'])
  })

  it('picks up appended lines', async () => {
    writeFileSync(file, toolLine('Edit', 'C:/r/a.ts') + '\n')
    const scanner = createEditScanner()
    await scanner.scan(file)
    appendFileSync(file, toolLine('Write', 'C:/r/b.ts') + '\n')
    expect(await scanner.scan(file)).toEqual(['C:/r/a.ts', 'C:/r/b.ts'])
  })

  it('counts a partial line once after it completes', async () => {
    const line = toolLine('Write', 'C:/r/b.ts')
    writeFileSync(file, toolLine('Edit', 'C:/r/a.ts') + '\n' + line.slice(0, 20))
    const scanner = createEditScanner()
    expect(await scanner.scan(file)).toEqual(['C:/r/a.ts'])
    appendFileSync(file, line.slice(20) + '\n')
    expect(await scanner.scan(file)).toEqual(['C:/r/a.ts', 'C:/r/b.ts'])
    expect(await scanner.scan(file)).toEqual(['C:/r/a.ts', 'C:/r/b.ts'])
  })

  it('restarts when the file shrinks', async () => {
    writeFileSync(file, toolLine('Edit', 'C:/r/a.ts') + '\n' + toolLine('Edit', 'C:/r/b.ts') + '\n')
    const scanner = createEditScanner()
    await scanner.scan(file)
    writeFileSync(file, toolLine('Write', 'C:/r/c.ts') + '\n')
    expect(await scanner.scan(file)).toEqual(['C:/r/c.ts'])
  })

  it('handles multi-byte characters and bad lines', async () => {
    writeFileSync(file, 'not json\n' + toolLine('Edit', 'C:/r/zażółć.ts') + '\n')
    const scanner = createEditScanner()
    expect(await scanner.scan(file)).toEqual(['C:/r/zażółć.ts'])
  })

  it('reads a file larger than one chunk, including a line across a chunk boundary', async () => {
    const lines = Array.from({ length: 6 }, (_, i) => toolLine('Edit', `C:/r/f${i}.ts`))
    writeFileSync(file, lines.join('\n') + '\n')
    const scanner = createEditScanner(lines[0].length + 10)
    const paths = await scanner.scan(file)
    expect(paths).toEqual(['C:/r/f0.ts', 'C:/r/f1.ts', 'C:/r/f2.ts', 'C:/r/f3.ts', 'C:/r/f4.ts', 'C:/r/f5.ts'])
    appendFileSync(file, toolLine('Write', 'C:/r/f0.ts') + '\n')
    expect(await scanner.scan(file)).toEqual(paths)
  })

  it('returns empty for a missing file', async () => {
    const scanner = createEditScanner()
    expect(await scanner.scan(join(dir, 'nope.jsonl'))).toEqual([])
  })
})
