import { describe, it, expect } from 'vitest'
import {
  runningSessionIds,
  findCopies,
  isAgentRunning,
  agentOwner,
  resumeTarget
} from '../src/main/sessions/copies'

const OLD = 'a93ec47f-c243-42d8-af44-d04d02507a01'
const NEW1 = '177d3c3d-073e-4616-803f-c5b8b8930737'
const NEW2 = 'b7b631d6-a1e0-446d-9103-2c7f5a0f225b'
const copyLine = (id: string): string =>
  `C:\\claude.exe --session-id ${id} --fork-session --resume ${OLD} --name ACAPP-3879 --settings C:\\s.json`
const hostLine = (id: string): string =>
  `C:\\claude.exe --bg-pty-host \\\\.\\pipe\\cc-daemon-x-pty-${id.slice(0, 8)} 200 50 -- ${copyLine(id)}`

describe('runningSessionIds', () => {
  it('collects every full id after --session-id', () => {
    expect(
      runningSessionIds([
        { commandLine: hostLine(NEW1), startedAt: 1 },
        { commandLine: copyLine(NEW1), startedAt: 2 },
        { commandLine: 'C:\\claude.exe', startedAt: 1 }
      ])
    ).toEqual(new Set([NEW1]))
  })
  it('collects the id of a job the daemon respawned with --resume <transcript path>', () => {
    const respawn = `C:\\claude.exe --resume C:\\Users\\me\\.claude\\projects\\C--repo\\${OLD}.jsonl --name ACAPP-4145`
    const forkFromPath = `C:\\claude.exe --fork-session --resume C:\\p\\${NEW2}.jsonl`
    expect(
      runningSessionIds([
        { commandLine: respawn, startedAt: 1 },
        { commandLine: forkFromPath, startedAt: 2 }
      ])
    ).toEqual(new Set([OLD]))
  })
})

describe('findCopies', () => {
  it('picks the newest copy per origin', () => {
    expect(
      findCopies([
        { commandLine: copyLine(NEW2), startedAt: 300 },
        { commandLine: copyLine(NEW1), startedAt: 100 }
      ])
    ).toEqual(new Map([[OLD, NEW2]]))
    expect(
      findCopies([
        { commandLine: copyLine(NEW2), startedAt: 100 },
        { commandLine: copyLine(NEW1), startedAt: 300 }
      ])
    ).toEqual(new Map([[OLD, NEW1]]))
  })

  it('prefers a copy with a transcript over a newer one without', () => {
    const procs = [
      { commandLine: copyLine(NEW2), startedAt: 300 },
      { commandLine: copyLine(NEW1), startedAt: 100 }
    ]
    expect(findCopies(procs, (id) => id === NEW1)).toEqual(new Map([[OLD, NEW1]]))
    expect(findCopies(procs, () => true)).toEqual(new Map([[OLD, NEW2]]))
  })

  it('reads the copy from a pty host line', () => {
    expect(findCopies([{ commandLine: hostLine(NEW1), startedAt: 1 }])).toEqual(new Map([[OLD, NEW1]]))
  })

  it('ignores a fork line without --session-id', () => {
    expect(
      findCopies([
        {
          commandLine: `claude -p P --resume ${OLD} --fork-session --no-session-persistence`,
          startedAt: 1
        }
      ])
    ).toEqual(new Map())
  })
})

describe('isAgentRunning', () => {
  it('is true for non-background kinds', () => {
    expect(isAgentRunning({ kind: 'interactive', sessionId: 'x' }, new Set())).toBe(true)
  })
  it('needs a running id for background', () => {
    expect(isAgentRunning({ kind: 'background', sessionId: NEW1 }, new Set())).toBe(false)
    expect(isAgentRunning({ kind: 'background', sessionId: NEW1 }, new Set([NEW1]))).toBe(true)
  })
})

describe('agentOwner', () => {
  it('maps an unknown copy to its origin', () => {
    expect(agentOwner(NEW1, new Map([[OLD, NEW1]]), () => false)).toBe(OLD)
  })
  it('keeps a known copy', () => {
    expect(agentOwner(NEW1, new Map([[OLD, NEW1]]), (id) => id === NEW1)).toBe(NEW1)
  })
  it('keeps a non-copy id', () => {
    expect(agentOwner(NEW2, new Map([[OLD, NEW1]]), () => false)).toBe(NEW2)
  })
})

describe('resumeTarget', () => {
  it('attaches to the copy', () => {
    expect(resumeTarget(OLD, new Map([[OLD, NEW1]]), new Set([NEW1]))).toEqual({
      kind: 'attach',
      attachId: NEW1
    })
  })
  it('attaches to a running id', () => {
    expect(resumeTarget(OLD, new Map(), new Set([OLD]))).toEqual({ kind: 'attach', attachId: OLD })
  })
  it('resumes otherwise', () => {
    expect(resumeTarget(OLD, new Map(), new Set())).toEqual({ kind: 'resume' })
  })
})
