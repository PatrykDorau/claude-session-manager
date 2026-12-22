import { describe, it, expect } from 'vitest'
import {
  parseSearch,
  startPrompt,
  parseBgId,
  ticketPrefix,
  repoRoots,
  startArgs,
  freeSessionArgs,
  claudeExeCandidates,
  attachCommand,
  repoForProject,
  reviewArgs,
  taskContext,
  addressArgs,
  scoreArgs,
  insightsTestArgs,
  warmUpTask,
  mediaFiles
} from '../src/main/tasks/tasks'
import type { Session } from '../src/renderer/src/types'

describe('attachCommand', () => {
  it('attaches by the 8-character agent id taken from the session id', () => {
    expect(attachCommand('01edb0c6-b2f6-49bd-8faa-9ca6f0f39963')).toBe('claude attach 01edb0c6')
  })
})

function s(over: Partial<Session>): Session {
  return {
    id: 'x',
    projectPath: '',
    projectName: 'p',
    gitBranch: null,
    ticket: null,
    firstPrompt: null,
    lastActive: 0,
    isLive: false,
    status: 'closed',
    watched: false,
    name: null,
    model: null,
    contextTokens: null,
    dirty: false,
    stages: [],
    ...over
  }
}

describe('parseSearch', () => {
  it('reads key, summary and status of each issue', () => {
    const json = {
      issues: [
        { key: 'A-1', fields: { summary: 'Fix', status: { name: 'In Progress' } } },
        { key: 'A-2', fields: { summary: null, status: {} } },
        { nope: true }
      ]
    }
    expect(parseSearch(json)).toEqual([
      { key: 'A-1', summary: 'Fix', status: 'In Progress' },
      { key: 'A-2', summary: '', status: '' }
    ])
  })
  it('returns an empty list for an error body', () => {
    expect(parseSearch({ errorMessages: ['bad jql'] })).toEqual([])
    expect(parseSearch(null)).toEqual([])
  })
})

describe('startPrompt', () => {
  it('fills every placeholder and keeps special characters', () => {
    expect(startPrompt('{ticket}: {title} ({ticket})', 'A-1', 'Fix "x" $y `z`')).toBe(
      'A-1: Fix "x" $y `z` (A-1)'
    )
  })
})

describe('parseBgId', () => {
  it('reads the id from the background banner with colour codes', () => {
    const out = 'Starting background service…\n\u001b[32mbackgrounded · e6ef59a3 · spike\u001b[0m\n  claude agents'
    expect(parseBgId(out)).toBe('e6ef59a3')
  })
  it('returns null when nothing was started', () => {
    expect(parseBgId('Error: not trusted')).toBeNull()
  })
})

describe('ticketPrefix', () => {
  it('takes the project part of the key', () => {
    expect(ticketPrefix('acweb-2400')).toBe('ACWEB')
  })
})

describe('repoRoots', () => {
  it('maps worktrees to their repo and lists each repo once', () => {
    const list = [
      s({ projectPath: 'C:\\P\\beta' }),
      s({ projectPath: 'C:\\P\\beta\\.claude\\worktrees\\A-1' }),
      s({ projectPath: 'C:/P/alpha/.claude/worktrees/B-2' }),
      s({ projectPath: '' })
    ]
    expect(repoRoots(list)).toEqual([
      { path: 'C:/P/alpha', name: 'alpha' },
      { path: 'C:\\P\\beta', name: 'beta' }
    ])
  })
})

describe('startArgs', () => {
  it('creates the worktree unless it already exists', () => {
    expect(startArgs('A-1', 'go', false)).toEqual(['--bg', '--worktree', 'A-1', '--name', 'A-1', 'go'])
    expect(startArgs('A-1', 'go', true)).toEqual(['--bg', '--name', 'A-1', 'go'])
  })
})

describe('freeSessionArgs', () => {
  it('starts a background session with the prompt and names it only when a name is given', () => {
    expect(freeSessionArgs('go', 'notes')).toEqual(['--bg', '--name', 'notes', 'go'])
    expect(freeSessionArgs('go', '  ')).toEqual(['--bg', 'go'])
  })
})

describe('claudeExeCandidates', () => {
  it('prefers a real exe, then the npm package binary next to claude.cmd, then the native install', () => {
    const where = 'C:\\npm\\claude\r\nC:\\npm\\claude.cmd\r\n'
    expect(claudeExeCandidates(where, 'C:\\Users\\me')).toEqual([
      'C:\\npm\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe',
      'C:\\Users\\me\\.local\\bin\\claude.exe'
    ])
    expect(claudeExeCandidates('C:\\x\\claude.exe\n', 'C:\\Users\\me')[0]).toBe('C:\\x\\claude.exe')
  })
})

describe('repoForProject', () => {
  const roots = [{ path: 'C:/P/acme/beta-fo-web', name: 'beta-fo-web' }]
  it('finds the local repo by the last segment of the GitLab project path', () => {
    expect(repoForProject('acme/beta-fo-web', roots)).toBe('C:/P/acme/beta-fo-web')
  })
  it('returns null when no local repo matches', () => {
    expect(repoForProject('acme/other', roots)).toBeNull()
  })
})

describe('reviewArgs', () => {
  it('starts a review in its own MR worktree so the main checkout keeps its branch', () => {
    expect(reviewArgs(42, 'https://g/x/-/merge_requests/42', false)).toEqual([
      '--bg', '--worktree', 'MR-42', '--name', 'MR-42', '/review-mr https://g/x/-/merge_requests/42'
    ])
  })
  it('reuses an existing MR worktree', () => {
    expect(reviewArgs(42, 'u', true)).toEqual(['--bg', '--name', 'MR-42', '/review-mr u'])
  })
})

describe('addressArgs', () => {
  const base = { iid: 7, url: 'https://g/x/-/merge_requests/7', ticket: 'ACAPP-1', folder: 'C:/r/.claude/worktrees/ACAPP-1', repo: 'C:/r', branch: 'feat/x', handoff: 'C:/o/11-2026/ACAPP-1/handoff.md', model: 'sonnet' as const }
  it('names the session after the ticket and works in the branch folder from the handoff', () => {
    const args = addressArgs(base)
    expect(args.slice(0, 5)).toEqual(['--bg', '--model', 'sonnet', '--name', 'ACAPP-1-cr'])
    expect(args).toHaveLength(6)
    expect(args[5]).toContain('C:/r/.claude/worktrees/ACAPP-1')
    expect(args[5]).toContain('C:/o/11-2026/ACAPP-1/handoff.md')
    expect(args[5]).toContain('address-mr-comments')
  })
  it('starts on the model it is given', () => {
    expect(addressArgs({ ...base, model: 'opus' }).slice(0, 3)).toEqual(['--bg', '--model', 'opus'])
  })
  it('asks for a worktree when the branch has no folder', () => {
    expect(addressArgs({ ...base, folder: null })[5]).toContain('git worktree add .claude/worktrees/ACAPP-1 feat/x')
  })
  it('works from the MR diff when there is no handoff', () => {
    expect(addressArgs({ ...base, handoff: null })[5]).toContain('handoff.md nie istnieje')
  })
})

describe('parseSearch — priority', () => {
  it('reads the priority name when Jira sends it', () => {
    const json = { issues: [{ key: 'A-1', fields: { summary: 'Fix', status: { name: 'To Do' }, priority: { name: 'Major' } } }] }
    expect(parseSearch(json)[0].priority).toBe('Major')
  })
})

describe('parseSearch — issue type', () => {
  it('reads the issue type when Jira sends it and omits it otherwise', () => {
    const json = {
      issues: [
        { key: 'A-1', fields: { summary: 'Fix', status: { name: 'To Do' }, issuetype: { name: 'Bug' } } },
        { key: 'A-2', fields: { summary: 'Fix', status: { name: 'To Do' } } }
      ]
    }
    const [typed, untyped] = parseSearch(json)
    expect(typed.type).toBe('Bug')
    expect('type' in untyped).toBe(false)
  })
})

describe('parseSearch — status category', () => {
  it('reads the status category when Jira sends it and omits it otherwise', () => {
    const json = {
      issues: [
        { key: 'A-1', fields: { summary: 'Fix', status: { name: 'To Do', statusCategory: { key: 'new' } } } },
        { key: 'A-2', fields: { summary: 'Fix', status: { name: 'To Do' } } }
      ]
    }
    const [categorized, plain] = parseSearch(json)
    expect(categorized.statusCategory).toBe('new')
    expect('statusCategory' in plain).toBe(false)
  })
})

describe('taskContext', () => {
  it('tells the session where to work, which base to use and how to get the server', () => {
    const worktree = String.raw`C:\repo\.claude\worktrees\ACWEB-2537`
    const text = taskContext('ACWEB-2537', worktree, String.raw`C:\repo`, new Date('2026-11-10T10:00:00Z'), String.raw`C:\Users\dev`)
    expect(text).toContain(worktree)
    expect(text).toContain('origin/develop')
    expect(text).toContain('cockpit.js server --ticket ACWEB-2537')
    expect(text).toContain(String.raw`Opis zadan\11-2026\ACWEB-2537`)
  })
})

describe('scoreArgs', () => {
  it('points at the metrics, incidents, applied and guide files and lists the metric keys', () => {
    const prompt = scoreArgs('2026-11-16', 'C:/Users/me')[1]
    ;['metrics/2026-11-16.json', 'incidents/2026-11-16.json', 'applied.json', 'guide.md', 'costAbove200k', '```json'].forEach((part) => expect(prompt).toContain(part))
    expect(prompt).not.toContain('## Zużycie')
    expect(prompt).not.toContain('rubric.md')
  })
  it('runs one headless sonnet pass that reads the day digests and writes the day proposals', () => {
    const args = scoreArgs('2026-11-16', 'C:/Users/me')
    expect(args).toContain('-p')
    expect(args[args.indexOf('--model') + 1]).toBe('sonnet')
    expect(args.slice(args.indexOf('--tools') + 1, args.indexOf('--tools') + 4)).toEqual(['Read', 'Glob', 'Grep'])
    expect(args.slice(args.indexOf('--allowedTools') + 1, args.indexOf('--allowedTools') + 4)).toEqual([
      'Read(./**)',
      'Read(//c/Users/me/.claude/CLAUDE.md)',
      'Read(//c/Users/me/.claude/skills/**)'
    ])
    expect(args.some((a) => a.includes('Write') || a.includes('Edit'))).toBe(false)
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('local')
    expect(args[args.indexOf('--permission-mode') + 1]).toBe('dontAsk')
    expect(args).toContain('--strict-mcp-config')
    expect(args[args.indexOf('--add-dir') + 1]).toBe('C:/Users/me/.claude/skills')
    const prompt = args[args.indexOf('-p') + 1]
    expect(prompt).toContain('metrics/2026-11-16.json')
    expect(prompt).toContain('```json')
    expect(prompt).toContain('Nie zapisuj żadnych plików')
    expect(prompt).toContain('dismissed.json')
    expect(prompt).not.toContain('wyłącznie')
    expect(prompt).toContain('przeczytaj plik docelowy')
  })
})

describe('insightsTestArgs', () => {
  it('starts a background session that tests the proposal with writing-skills before applying it', () => {
    const p = { id: 'p1', target: 'C:/h/.claude/CLAUDE.md', title: 'Shorter rule', evidence: ['s1'], find: 'old', replace: 'new' }
    const args = insightsTestArgs(p)
    expect(args.slice(0, 3)).toEqual(['--bg', '--name', 'insights-p1'])
    expect(args[3]).toContain('Użyj superpowers:writing-skills: przetestuj tę zmianę (baseline i green) zanim ją zastosujesz: ')
    expect(args[3]).toContain('"find": "old"')
  })
})

describe('warmUpTask', () => {
  const run = (over: Partial<Parameters<typeof warmUpTask>[0]> = {}): { calls: string[]; logs: string[]; done: Promise<void> } => {
    const calls: string[] = []
    const logs: string[] = []
    const done = warmUpTask({
      waitFolder: async () => (calls.push('wait'), true),
      link: () => void calls.push('link'),
      startServer: async () => (calls.push('server'), { url: 'http://localhost:5173' }),
      waitServer: async () => (calls.push('ready'), true),
      openChrome: async (url) => calls.push(`chrome:${url}`),
      log: (m) => void logs.push(m),
      ...over
    })
    return { calls, logs, done }
  }
  it('starts the server and then Chrome on its URL', async () => {
    const r = run()
    await r.done
    expect(r.calls).toEqual(['wait', 'link', 'server', 'ready', 'chrome:http://localhost:5173'])
  })
  it('stops when the folder never appears', async () => {
    const r = run({ waitFolder: async () => false })
    await r.done
    expect(r.calls).toEqual([])
    expect(r.logs).toHaveLength(1)
  })
  it('stops when the server fails or has no URL', async () => {
    const failed = run({ startServer: async () => (failed.calls.push('server'), { error: 'x' }) })
    await failed.done
    expect(failed.calls).toEqual(['wait', 'link', 'server'])
    expect(failed.logs).toHaveLength(1)
    const noUrl = run({ startServer: async () => (noUrl.calls.push('server'), {}) })
    await noUrl.done
    expect(noUrl.calls.some((c) => c.startsWith('chrome'))).toBe(false)
  })
  it('skips Chrome when the server never starts answering', async () => {
    const r = run({ waitServer: async () => false })
    await r.done
    expect(r.calls).toEqual(['wait', 'link', 'server'])
    expect(r.logs).toHaveLength(1)
  })
  it('logs a thrown error instead of rejecting', async () => {
    const r = run({
      link: () => {
        throw new Error('boom')
      }
    })
    await expect(r.done).resolves.toBeUndefined()
    expect(r.logs).toHaveLength(1)
  })
})

describe('mediaFiles', () => {
  it('lists videos then images by name, ignoring case and other files', () => {
    expect(mediaFiles(['b.png', 'repro.webm', 'plan.md', 'A.PNG', 'fix.mp4', 'x.mov', 's.JPG', 'g.gif', 'c.jpeg'])).toEqual([
      { name: 'fix.mp4', kind: 'video' },
      { name: 'repro.webm', kind: 'video' },
      { name: 'x.mov', kind: 'video' },
      { name: 'A.PNG', kind: 'image' },
      { name: 'b.png', kind: 'image' },
      { name: 'c.jpeg', kind: 'image' },
      { name: 'g.gif', kind: 'image' },
      { name: 's.JPG', kind: 'image' }
    ])
  })

  it('returns nothing for other files', () => {
    expect(mediaFiles(['notes.txt'])).toEqual([])
  })
})
