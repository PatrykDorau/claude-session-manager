import { describe, it, expect } from 'vitest'
import {
  ticketTag,
  hintRepo,
  resolveProject,
  learnRule,
  migrateRepoByPrefix
} from '../src/main/tasks/projects'

const smart = {
  name: 'tigo-fo-smarttv',
  path: 'C:\\P\\tigo-fo-smarttv',
  rules: [{ prefix: 'SOFRMPT', tag: 'FO_SMART_TV' }]
}
const web = {
  name: 'tigo-fo-web',
  path: 'C:\\P\\tigo-fo-web',
  rules: [{ prefix: 'SOFRMPT', tag: 'FO_WEB' }]
}
const reshet = {
  name: 'reshet-fo-smarttv',
  path: 'C:\\P\\reshet\\reshet-fo-smarttv',
  rules: [{ prefix: 'SOFRESHET', tag: null }]
}

describe('projects', () => {
  it('reads the leading tag', () => {
    expect(ticketTag('[FO_SMART_TV] No channel info')).toBe('FO_SMART_TV')
    expect(ticketTag('  [fo_web] x')).toBe('FO_WEB')
    expect(ticketTag('No tag [FO_WEB]')).toBeNull()
  })
  it('picks the project by prefix and tag', () => {
    expect(resolveProject('SOFRMPT-3954', '[FO_SMART_TV] x', [smart, web])).toBe(smart.path)
    expect(resolveProject('SOFRMPT-3950', '[FO_WEB] x', [smart, web])).toBe(web.path)
  })
  it('falls back to a prefix-only rule, also for an unknown title', () => {
    expect(resolveProject('SOFRESHET-28', '', [reshet])).toBe(reshet.path)
    expect(resolveProject('SOFRESHET-28', '[FO_WEB] x', [reshet])).toBe(reshet.path)
  })
  it('returns null when nothing or more than one prefix-only rule matches', () => {
    expect(resolveProject('SOFNJJ-1', '[FO_WEB] x', [smart, web])).toBeNull()
    const other = { ...reshet, path: 'C:\\P\\other', rules: [{ prefix: 'SOFRESHET', tag: null }] }
    expect(resolveProject('SOFRESHET-1', '', [reshet, other])).toBeNull()
  })
  it('learns a rule on an existing project, matching paths loosely', () => {
    const next = learnRule([smart], 'SOFNJJ-2499', '[FO_SMART_TV] x', 'c:/p/tigo-fo-smarttv/')
    expect(next[0].rules).toContainEqual({ prefix: 'SOFNJJ', tag: 'FO_SMART_TV' })
    expect(next).toHaveLength(1)
  })
  it('creates a project when the path is new, and does not duplicate a rule', () => {
    const next = learnRule([], 'SOFRESHET-28', '[FO_WEB] x', 'C:\\P\\reshet\\reshet-player-web')
    expect(next).toEqual([
      {
        name: 'reshet-player-web',
        path: 'C:\\P\\reshet\\reshet-player-web',
        rules: [{ prefix: 'SOFRESHET', tag: 'FO_WEB' }]
      }
    ])
    expect(learnRule(next, 'SOFRESHET-29', '[FO_WEB] y', next[0].path)).toEqual(next)
  })
  it('migrates repoByPrefix only into an empty project list', () => {
    expect(migrateRepoByPrefix([], { SOFRMPT: 'C:\\P\\tigo-fo-smarttv' })).toEqual([
      {
        name: 'tigo-fo-smarttv',
        path: 'C:\\P\\tigo-fo-smarttv',
        rules: [{ prefix: 'SOFRMPT', tag: null }]
      }
    ])
    expect(migrateRepoByPrefix([web], { SOFRMPT: 'C:\\P\\x' })).toEqual([web])
  })
  it('does not resurrect projects once repoByPrefix was cleared after migrating', () => {
    expect(migrateRepoByPrefix([], {})).toEqual([])
  })
})

describe('hintRepo', () => {
  const roots = [
    { path: 'C:/p/tigo-fo-web', name: 'tigo-fo-web' },
    { path: 'C:/p/tigo-fo-smarttv', name: 'tigo-fo-smarttv' },
    { path: 'C:/p/krs-fo-smarttv', name: 'krs-fo-smarttv' }
  ]
  it('matches the joined tag word and the prefix word', () => {
    expect(hintRepo('SOFKRS-1', '[FO_SMART_TV] x', roots)).toBe('C:/p/krs-fo-smarttv')
  })
  it('matches a web tag', () => {
    expect(hintRepo('SOFTIGO-2', '[FO_WEB] x', roots)).toBe('C:/p/tigo-fo-web')
  })
  it('returns null on a tie', () => {
    expect(hintRepo('SOFRMPT-3', '[FO_SMART_TV] x', roots)).toBeNull()
  })
  it('returns null when nothing matches', () => {
    expect(hintRepo('SOFXYZ-4', 'no tag', roots)).toBeNull()
  })
})

describe('hintRepo weak matches', () => {
  const roots = [
    { path: 'C:/p/tigo-fo-web', name: 'tigo-fo-web' },
    { path: 'C:/p/krs-fo-smarttv', name: 'krs-fo-smarttv' },
    { path: 'C:/p/info-tools', name: 'info-tools' }
  ]
  it('returns null for a single weak word', () => {
    expect(hintRepo('SOFXYZ-5', '[BO_WEB] x', roots)).toBeNull()
  })
  it('returns null for empty roots', () => {
    expect(hintRepo('SOFKRS-1', '[FO_SMART_TV] x', [])).toBeNull()
  })
  it('returns null when only the prefix matches', () => {
    expect(hintRepo('SOFKRS-9', 'no tag', roots)).toBeNull()
  })
  it('does not match inside a segment', () => {
    expect(hintRepo('SOFXYZ-6', '[FO_X] x', [{ path: 'C:/p/info', name: 'info' }])).toBeNull()
  })
})
