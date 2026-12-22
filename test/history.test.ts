import { describe, expect, it } from 'vitest'
import {
  HISTORY_LIMIT,
  LOG_FORMAT,
  MAIN_LINES,
  classifyQuery,
  isMergeCommit,
  logArgs,
  matchesTicketKey,
  mergeHits,
  newestRelease,
  parseAuthors,
  parseLog,
  sinceArg,
  type CommitHit,
  type HistoryQuery
} from '../src/main/git/history'

const makeQuery = (over: Partial<HistoryQuery> = {}): HistoryQuery => ({
  text: '',
  repo: null,
  author: null,
  since: '30d',
  ...over
})

const shaOf = (hit: CommitHit): string => hit.sha
const emailOf = (author: { email: string }): string => author.email
const isGrep = (arg: string): boolean => arg.startsWith('--grep')
const isSince = (arg: string): boolean => arg.startsWith('--since')
const makeIndexed = (_: unknown, index: number): CommitHit =>
  makeHit({ sha: `s${index}`, committedAt: index })
const makeHit = (over: Partial<CommitHit> = {}): CommitHit => ({
  repo: '/r',
  repoName: 'r',
  sha: 'a',
  parents: ['p'],
  author: 'A',
  email: 'a@x.pl',
  committedAt: 1000,
  authoredAt: 1000,
  subject: 's',
  ...over
})

describe('constants', () => {
  it('exposes limits and lines', () => {
    expect(HISTORY_LIMIT).toBe(200)
    expect(LOG_FORMAT).toBe('%H%x1f%P%x1f%an%x1f%ae%x1f%ct%x1f%at%x1f%s%x1e')
    expect(MAIN_LINES).toEqual(['origin/develop', 'origin/uat', 'origin/master', 'origin/main'])
  })
})

describe('classifyQuery', () => {
  it('classifies queries', () => {
    expect(classifyQuery('SOFKRS-1234')).toBe('ticket')
    expect(classifyQuery('sofkrs-1234')).toBe('ticket')
    expect(classifyQuery('a1b2c3d')).toBe('hash')
    expect(classifyQuery('A1B2C3D')).toBe('hash')
    expect(classifyQuery('a1b2c3')).toBe('text')
    expect(classifyQuery('focus fix')).toBe('text')
    expect(classifyQuery('  ')).toBe('empty')
  })
})

describe('sinceArg', () => {
  it('maps ranges', () => {
    expect(sinceArg('7d')).toBe('7.days.ago')
    expect(sinceArg('30d')).toBe('30.days.ago')
    expect(sinceArg('90d')).toBe('90.days.ago')
    expect(sinceArg('1y')).toBe('1.year.ago')
    expect(sinceArg('all')).toBeNull()
  })
})

describe('logArgs', () => {
  it('builds ticket args', () => {
    const args = logArgs(makeQuery({ text: 'sofkrs-1234' }), 'ticket')
    expect(args).toContain('log')
    expect(args).toContain('--all')
    expect(args).toContain('--max-count=201')
    expect(args).toContain(`--format=${LOG_FORMAT}`)
    expect(args).toContain('-i')
    expect(args).toContain('--grep=SOFKRS-1234([^0-9]|$)')
    expect(args).toContain('--since=30.days.ago')
  })

  it('matches the author case-insensitively for every kind', () => {
    expect(logArgs(makeQuery({ author: 'a@x.pl' }), 'empty')).toContain('-i')
    expect(logArgs(makeQuery({ author: 'a@x.pl' }), 'hash')).toContain('-i')
    expect(logArgs(makeQuery(), 'empty')).not.toContain('-i')
  })

  it('builds text args', () => {
    const args = logArgs(makeQuery({ text: 'focus fix' }), 'text')
    expect(args).toContain('--fixed-strings')
    expect(args).toContain('--grep=focus fix')
  })

  it('adds no grep for hash and empty', () => {
    expect(logArgs(makeQuery({ text: 'a1b2c3d' }), 'hash').some(isGrep)).toBe(false)
    expect(logArgs(makeQuery(), 'empty').some(isGrep)).toBe(false)
  })

  it('omits since for all and adds author', () => {
    const args = logArgs(makeQuery({ since: 'all', author: 'jan@x.pl' }), 'empty')
    expect(args.some(isSince)).toBe(false)
    expect(args).toContain('--author=jan@x\\.pl')
  })

  it('escapes regex metacharacters in the author', () => {
    const args = logArgs(makeQuery({ author: 'a+b(c)@x.pl' }), 'ticket')
    expect(args).toContain('--author=a\\+b\\(c\\)@x\\.pl')
    expect(args).toContain('--extended-regexp')
  })

  it('uses extended regexp for empty kind and not for text kind', () => {
    expect(logArgs(makeQuery({ author: 'a@x.pl' }), 'empty')).toContain('--extended-regexp')
    expect(logArgs(makeQuery({ text: 'x' }), 'text')).not.toContain('--extended-regexp')
  })

  it('keeps the author literal under fixed strings', () => {
    const args = logArgs(makeQuery({ text: 'focus', author: 'jan@x.pl' }), 'text')
    expect(args).toContain('--author=jan@x.pl')
  })
})

describe('parseLog', () => {
  it('parses records', () => {
    const out = [
      'h1\x1fp1 p2\x1fAnn\x1fann@x.pl\x1f100\x1f90\x1fsubj one\x1e',
      '\nh2\x1f\x1fBob\x1fbob@x.pl\x1f200\x1f190\x1fsubj two\x1e'
    ].join('')
    const hits = parseLog(out, '/r', 'r')
    expect(hits).toHaveLength(2)
    expect(hits[0]).toEqual({
      repo: '/r',
      repoName: 'r',
      sha: 'h1',
      parents: ['p1', 'p2'],
      author: 'Ann',
      email: 'ann@x.pl',
      committedAt: 100000,
      authoredAt: 90000,
      subject: 'subj one'
    })
    expect(hits[1].sha).toBe('h2')
    expect(hits[1].parents).toEqual([])
  })

  it('returns empty for empty output', () => {
    expect(parseLog('', '/r', 'r')).toEqual([])
  })
})

describe('matchesTicketKey', () => {
  it('matches on boundaries', () => {
    expect(matchesTicketKey('fix SOFKRS-1234 focus', 'SOFKRS-1234')).toBe(true)
    expect(matchesTicketKey('SOFKRS-12345', 'SOFKRS-1234')).toBe(false)
    expect(matchesTicketKey('XSOFKRS-1234', 'SOFKRS-1234')).toBe(false)
    expect(matchesTicketKey('[sofkrs-1234]', 'SOFKRS-1234')).toBe(true)
  })
})

describe('mergeHits', () => {
  it('dedupes and sorts', () => {
    const merged = mergeHits(
      [
        [makeHit({ sha: 'a', committedAt: 1 }), makeHit({ sha: 'b', committedAt: 3 })],
        [makeHit({ sha: 'a', committedAt: 1 }), makeHit({ sha: 'c', committedAt: 2 })]
      ],
      200
    )
    expect(merged.hits.map(shaOf)).toEqual(['b', 'c', 'a'])
    expect(merged.isTruncated).toBe(false)
  })

  it('keeps same sha from different repos', () => {
    const merged = mergeHits([[makeHit({ repo: '/a' })], [makeHit({ repo: '/b' })]], 200)
    expect(merged.hits).toHaveLength(2)
  })

  it('truncates at limit', () => {
    const list = Array.from({ length: 201 }, makeIndexed)
    const merged = mergeHits([list], 200)
    expect(merged.hits).toHaveLength(200)
    expect(merged.isTruncated).toBe(true)
  })
})

describe('isMergeCommit', () => {
  it('detects merges', () => {
    expect(isMergeCommit(makeHit({ parents: ['a', 'b'] }))).toBe(true)
    expect(isMergeCommit(makeHit({ parents: ['a'] }))).toBe(false)
  })
})

describe('newestRelease', () => {
  it('returns first line', () => {
    expect(newestRelease('origin/release/temp-release-2026-11-17\norigin/release/15.2.0\n')).toBe(
      'origin/release/temp-release-2026-11-17'
    )
    expect(newestRelease('')).toBeNull()
  })
})

describe('parseAuthors', () => {
  it('puts own email first and collapses case', () => {
    const out = ['Ann\x1fann@x.pl', 'Ann\x1fANN@x.pl', 'Ann\x1fann@x.pl', 'Me\x1fme@x.pl'].join(
      '\n'
    )
    const authors = parseAuthors(out, 'ME@x.pl')
    expect(authors.map(emailOf)).toEqual(['me@x.pl', 'ann@x.pl'])
  })

  it('orders by frequency without own email', () => {
    const out = ['B\x1fb@x.pl', 'A\x1fa@x.pl', 'A\x1fa@x.pl'].join('\n')
    expect(parseAuthors(out, null).map(emailOf)).toEqual(['a@x.pl', 'b@x.pl'])
  })
})
