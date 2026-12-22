import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runGit } from '../src/main/core/processes'
import type { CommitHit, HistoryQuery } from '../src/main/git/history'
import {
  EMPTY_TREE,
  commitBase,
  ideCommitChanges,
  ideCommitFiles,
  ideReadCommit
} from '../src/main/git/codeview'
import {
  commitBody,
  containment,
  fetchRepos,
  freshness,
  listAuthors,
  mainLines,
  repoIdentities,
  searchCommits,
  ticketSummaries,
  type LineContainment,
  type RepoInfo
} from '../src/main/git/historygit'

const EMAIL = 'tester@example.com'
const PLUS_EMAIL = 'jan+x@x.pl'

let root = ''
let clone = ''
let worktree = ''
let broken = ''
let repo: RepoInfo
const shas: Record<string, string> = {}

const git = (cwd: string, args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

const configure = (cwd: string): void => {
  git(cwd, ['config', 'user.name', 'Tester'])
  git(cwd, ['config', 'user.email', EMAIL])
  git(cwd, ['config', 'commit.gpgsign', 'false'])
  git(cwd, ['config', 'core.autocrlf', 'false'])
}

const commitFile = (file: string, subject: string): string => {
  writeFileSync(join(clone, file), `${subject}\n`)
  git(clone, ['add', file])
  git(clone, ['commit', '-q', '-m', subject])
  return git(clone, ['rev-parse', 'HEAD'])
}

const normalizePath = (p: string): string => resolve(p).toLowerCase()

const makeQuery = (over: Partial<HistoryQuery> = {}): HistoryQuery => ({
  text: '',
  repo: null,
  author: null,
  since: 'all',
  ...over
})

const byRef = (lines: LineContainment[], label: string): LineContainment | undefined => {
  const isLabel = (line: LineContainment): boolean => line.label === label
  return lines.find(isLabel)
}

const toSubject = (hit: CommitHit): string => hit.subject

beforeAll(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'hist-')))
  const origin = join(root, 'origin.git')
  clone = join(root, 'clone')
  worktree = join(root, 'wt')
  broken = join(root, 'broken')
  git(root, ['init', '-q', '--bare', '-b', 'develop', origin])
  git(root, ['init', '-q', '-b', 'develop', clone])
  configure(clone)
  git(clone, ['remote', 'add', 'origin', origin])
  shas.init = commitFile('a.txt', 'init')
  shas.first = commitFile('b.txt', 'AB-1 first change')
  shas.other = commitFile('c.txt', 'AB-12 other')
  shas.second = commitFile('d.txt', 'AB-1 second change')
  git(clone, ['checkout', '-q', '-b', 'feat/AB-1'])
  shas.third = commitFile('e.txt', 'AB-1 third change')
  git(clone, ['checkout', '-q', 'develop'])
  git(clone, ['merge', '-q', '--no-ff', 'feat/AB-1', '-m', "Merge branch 'feat/AB-1'"])
  shas.merge = git(clone, ['rev-parse', 'HEAD'])
  writeFileSync(join(clone, 'f.txt'), 'plus\n')
  git(clone, ['add', 'f.txt'])
  git(clone, ['commit', '-q', '-m', 'plus author commit', `--author=Plus Tester <${PLUS_EMAIL}>`])
  shas.plus = git(clone, ['rev-parse', 'HEAD'])
  git(clone, ['checkout', '-q', '-b', 'release/1.0', shas.init])
  git(clone, ['cherry-pick', '-x', shas.first])
  shas.firstCopy = git(clone, ['rev-parse', 'HEAD'])
  git(clone, ['cherry-pick', shas.second])
  git(clone, ['checkout', '-q', 'develop'])
  git(clone, ['push', '-q', 'origin', '--all'])
  git(clone, ['fetch', '-q', 'origin'])
  git(clone, ['worktree', 'add', '-q', '-b', 'wt-branch', worktree])
  git(root, ['init', '-q', '-b', 'develop', broken])
  configure(broken)
  git(broken, ['remote', 'add', 'origin', join(root, 'missing.git')])
  repo = { path: clone, name: 'clone' }
}, 60_000)

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

describe('runGit env', () => {
  it('passes extra env to git', async () => {
    const res = await runGit(clone, ['var', 'GIT_AUTHOR_IDENT'], { GIT_AUTHOR_NAME: 'Env Name' })
    expect(res.out).toContain('Env Name')
  })
})

describe('repoIdentities', () => {
  it('dedupes worktrees to the main checkout and skips non-repos', async () => {
    const repos = await repoIdentities([clone, worktree, root])
    expect(repos).toHaveLength(1)
    expect(normalizePath(repos[0].path)).toBe(normalizePath(clone))
    expect(repos[0].name).toBe('clone')
  })
})

describe('searchCommits', () => {
  it('finds ticket commits only, merge included', async () => {
    const result = await searchCommits([repo], makeQuery({ text: 'AB-1' }))
    expect(result.kind).toBe('ticket')
    expect(result.hits.map(toSubject).sort()).toEqual([
      'AB-1 first change',
      'AB-1 first change',
      'AB-1 second change',
      'AB-1 second change',
      'AB-1 third change',
      "Merge branch 'feat/AB-1'"
    ])
    expect(result.isTruncated).toBe(false)
  })

  it('resolves a short hash', async () => {
    const result = await searchCommits([repo], makeQuery({ text: shas.other.slice(0, 7) }))
    expect(result.kind).toBe('hash')
    expect(result.hits).toHaveLength(1)
    expect(result.hits[0].sha).toBe(shas.other)
    expect(result.hits[0].repo).toBe(clone)
  })

  it('falls back to text for an unknown hash', async () => {
    const result = await searchCommits([repo], makeQuery({ text: 'deadbeef' }))
    expect(result.kind).toBe('text')
    expect(result.hits).toEqual([])
  })

  it('filters by repo path only', async () => {
    const byOther = await searchCommits([repo], makeQuery({ text: 'AB-1', repo: broken }))
    const byName = await searchCommits([repo], makeQuery({ text: 'AB-1', repo: 'clone' }))
    const byPath = await searchCommits([repo], makeQuery({ text: 'AB-1', repo: clone }))
    expect(byOther.hits).toEqual([])
    expect(byName.hits).toEqual([])
    expect(byPath.hits.length).toBeGreaterThan(0)
  })

  it('matches the author with dots as a literal, in text and empty modes', async () => {
    const text = await searchCommits([repo], makeQuery({ text: 'change', author: EMAIL }))
    const empty = await searchCommits([repo], makeQuery({ author: EMAIL }))
    expect(text.hits.length).toBeGreaterThan(0)
    expect(empty.hits.length).toBeGreaterThan(0)
  })

  it('matches an author email with a plus sign', async () => {
    const empty = await searchCommits([repo], makeQuery({ author: PLUS_EMAIL }))
    const text = await searchCommits([repo], makeQuery({ text: 'plus', author: PLUS_EMAIL }))
    const ticket = await searchCommits([repo], makeQuery({ text: 'AB-1', author: PLUS_EMAIL }))
    expect(empty.hits.map(toSubject)).toEqual(['plus author commit'])
    expect(text.hits.map(toSubject)).toEqual(['plus author commit'])
    expect(ticket.hits).toEqual([])
  })

  it('matches a ticket key with an author filter', async () => {
    const result = await searchCommits([repo], makeQuery({ text: 'AB-12', author: EMAIL }))
    expect(result.hits.map(toSubject)).toEqual(['AB-12 other'])
  })
})

describe('listAuthors', () => {
  it('lists the fixture author', async () => {
    expect(await listAuthors([repo], 'all')).toEqual([
      { name: 'Tester', email: EMAIL },
      { name: 'Plus Tester', email: PLUS_EMAIL }
    ])
  })
})

describe('commitBody', () => {
  it('returns the body without the subject', async () => {
    const bodied = join(root, 'bodied')
    git(root, ['init', '-q', '-b', 'develop', bodied])
    configure(bodied)
    writeFileSync(join(bodied, 'a.txt'), 'a\n')
    git(bodied, ['add', 'a.txt'])
    git(bodied, ['commit', '-q', '-m', 'AB-2 subject', '-m', 'first line\nsecond line'])
    const sha = git(bodied, ['rev-parse', 'HEAD'])
    expect(await commitBody(bodied, sha)).toBe('first line\nsecond line')
  })

  it('returns an empty body for a subject-only commit and an unknown sha', async () => {
    expect(await commitBody(clone, shas.first)).toBe('')
    expect(await commitBody(clone, 'deadbeefdeadbeef')).toBe('')
  })
})

describe('mainLines', () => {
  it('returns existing main lines and the newest release', async () => {
    expect(await mainLines(clone)).toEqual(['origin/develop', 'origin/release/1.0'])
  })
})

describe('containment', () => {
  it('marks a -x cherry-pick as a copy with its sha', async () => {
    const lines = await containment(clone, shas.first, true)
    expect(byRef(lines, 'develop')).toEqual({
      ref: 'origin/develop',
      label: 'develop',
      state: 'yes',
      copySha: null
    })
    expect(byRef(lines, 'release/1.0')).toEqual({
      ref: 'origin/release/1.0',
      label: 'release/1.0',
      state: 'copy',
      copySha: shas.firstCopy
    })
  })

  it('marks a plain cherry-pick as a copy without sha', async () => {
    const lines = await containment(clone, shas.second, true)
    expect(byRef(lines, 'release/1.0')?.state).toBe('copy')
    expect(byRef(lines, 'release/1.0')?.copySha).toBeNull()
  })

  it('uses ancestry only when not deep', async () => {
    const lines = await containment(clone, shas.first, false)
    expect(byRef(lines, 'develop')?.state).toBe('yes')
    expect(byRef(lines, 'release/1.0')?.state).toBe('no')
  })

  it('handles the root commit', async () => {
    const lines = await containment(clone, shas.init, true)
    expect(byRef(lines, 'release/1.0')?.state).toBe('yes')
  })

  it('reports no for a commit on develop only', async () => {
    const lines = await containment(clone, shas.third, true)
    expect(byRef(lines, 'release/1.0')?.state).toBe('no')
  })
})

describe('ticketSummaries', () => {
  it('counts non-merge commits and their containment per line', async () => {
    const { hits } = await searchCommits([repo], makeQuery({ text: 'AB-1' }))
    const developShas = [shas.first, shas.second, shas.third, shas.merge]
    const isOnDevelop = (hit: CommitHit): boolean => developShas.includes(hit.sha)
    expect(await ticketSummaries([repo], hits.filter(isOnDevelop), 'ab-1')).toEqual([
      {
        repo: clone,
        repoName: 'clone',
        key: 'AB-1',
        count: 3,
        lines: [
          { label: 'develop', contained: 3 },
          { label: 'release/1.0', contained: 2 }
        ]
      }
    ])
  })
})

describe('ticketSummaries with cherry-picked copies', () => {
  it('counts a -x pick and its original once', async () => {
    const { hits } = await searchCommits([repo], makeQuery({ text: 'AB-1' }))
    const isFirstPair = (hit: CommitHit): boolean =>
      hit.sha === shas.first || hit.sha === shas.firstCopy
    const [summary] = await ticketSummaries([repo], hits.filter(isFirstPair), 'AB-1')
    expect(summary.count).toBe(1)
    expect(summary.lines).toEqual([
      { label: 'develop', contained: 1 },
      { label: 'release/1.0', contained: 1 }
    ])
  })

  it('collapses every copy across all search hits', async () => {
    const { hits } = await searchCommits([repo], makeQuery({ text: 'AB-1' }))
    const [summary] = await ticketSummaries([repo], hits, 'AB-1')
    expect(summary.count).toBe(3)
    expect(summary.lines).toEqual([
      { label: 'develop', contained: 3 },
      { label: 'release/1.0', contained: 2 }
    ])
  })
})

describe('commit diff', () => {
  const toPath = (file: { path: string }): string => file.path

  it('uses the empty tree as base of the root commit', async () => {
    expect(await commitBase(clone, shas.init)).toBe(EMPTY_TREE)
    const changes = await ideCommitChanges(clone, shas.init)
    expect(changes.base).toBe('4b825dc6')
    expect(changes.target).toBe('4b825dc6')
    expect(changes.branch).toBe(shas.init.slice(0, 8))
    expect(changes.isReadOnly).toBe(true)
    expect(changes.files).toHaveLength(1)
    expect(changes.files[0]).toMatchObject({ path: 'a.txt', state: 'added', added: 1, removed: 0 })
  })

  it('diffs a merge commit against its first parent only', async () => {
    expect(await commitBase(clone, shas.merge)).toBe(shas.second)
    const changes = await ideCommitChanges(clone, shas.merge)
    expect(changes.files.map(toPath)).toEqual(['e.txt'])
    expect(changes.base).toBe(shas.second.slice(0, 8))
  })

  it('reads both sides of a commit', async () => {
    expect(await ideReadCommit(clone, shas.init, 'a.txt', true)).toBe('')
    expect(await ideReadCommit(clone, shas.init, 'a.txt', false)).toBe('init\n')
    expect(await ideReadCommit(clone, shas.first, 'b.txt', true)).toBeNull()
    expect(await ideReadCommit(clone, shas.first, 'a.txt', true)).toBe('init\n')
  })

  it('lists the files of a commit tree', async () => {
    expect(await ideCommitFiles(clone, shas.first)).toEqual(['a.txt', 'b.txt'])
  })

  it('rejects an invalid sha and an unsafe path', async () => {
    expect(await commitBase(clone, 'zz')).toBeNull()
    expect((await ideCommitChanges(clone, 'zz')).files).toEqual([])
    expect(await ideReadCommit(clone, 'zz', 'a.txt', false)).toBeNull()
    expect(await ideCommitFiles(clone, 'zz')).toEqual([])
    expect(await ideReadCommit(clone, shas.first, '../x', false)).toBeNull()
    expect(await ideReadCommit(clone, '--output=x', 'a.txt', false)).toBeNull()
  })
})

describe('fetchRepos', () => {
  it('records a failure and keeps fetching other repos', async () => {
    const bad: RepoInfo = { path: broken, name: 'broken' }
    const result = await fetchRepos([bad, repo], true)
    expect(result[0].error).not.toBeNull()
    expect(result[0].isFetching).toBe(false)
    expect(result[1].error).toBeNull()
    expect(result[1].fetchedAt).not.toBeNull()
  })

  it('skips fresh repos unless forced and reports freshness', async () => {
    const before = freshness([repo])[0].fetchedAt
    const result = await fetchRepos([repo], false)
    expect(result[0].fetchedAt).toBe(before)
    expect(result[0].repo).toBe(clone)
  })
})
