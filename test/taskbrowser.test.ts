import { describe, it, expect } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { PLAYWRIGHT_MCP_VERSION, playwrightCliPath, pickChromePort, claudeProjectKey, withTaskMcp, taskChromeProfile, seedProfile, writeTaskMcpFile, taskMcpArgs } from '../src/main/devserver/taskbrowser'

describe('pickChromePort', () => {
  it('takes the lowest free port from 9301', () => {
    expect(pickChromePort([])).toBe(9301)
    expect(pickChromePort([9301, 9302, 9304])).toBe(9303)
  })
})

describe('claudeProjectKey', () => {
  it('uses forward slashes like Claude Code does', () => {
    expect(claudeProjectKey(String.raw`C:\repo\.claude\worktrees\ACWEB-2537`)).toBe('C:/repo/.claude/worktrees/ACWEB-2537')
  })
})

describe('taskChromeProfile', () => {
  it('keeps one profile folder per ticket', () => {
    expect(taskChromeProfile('ACWEB-2537')).toBe(String.raw`C:\Chrome dev session\tasks\ACWEB-2537`)
  })
})

describe('playwrightCliPath', () => {
  it('returns the installed cli path when it exists', () => {
    const isExisting = (p: string): boolean => p === join('C:/ad', 'npm', 'node_modules', '@playwright', 'mcp', 'cli.js')
    expect(playwrightCliPath('C:/ad', isExisting)).toBe(join('C:/ad', 'npm', 'node_modules', '@playwright', 'mcp', 'cli.js'))
  })
  it('returns null when the cli is missing', () => {
    expect(playwrightCliPath('C:/ad', () => false)).toBeNull()
  })
})

describe('withTaskMcp', () => {
  const server = (port: number): unknown => ({
    type: 'stdio',
    command: 'npx',
    args: ['-y', `@playwright/mcp@${PLAYWRIGHT_MCP_VERSION}`, '--config', 'C:/cfg.json', '--cdp-endpoint', `http://localhost:${port}`],
    env: {}
  })
  it('uses node and the installed cli when present', () => {
    const next = withTaskMcp({ projects: {} }, 'C:/repo/wt', 9304, 'C:/cfg.json', 'C:/cli.js')
    expect(next.projects['C:/repo/wt'].mcpServers.playwright).toEqual({
      type: 'stdio',
      command: 'node',
      args: ['C:/cli.js', '--config', 'C:/cfg.json', '--cdp-endpoint', 'http://localhost:9304'],
      env: {}
    })
  })
  it('falls back to npx with the pinned version', () => {
    const next = withTaskMcp({ projects: {} }, 'C:/repo/wt', 9305, 'C:/cfg.json', null)
    expect(next.projects['C:/repo/wt'].mcpServers.playwright.args[1]).toBe('@playwright/mcp@0.0.86')
  })
  it('adds a folder-only Playwright server that points at the task Chrome', () => {
    const next = withTaskMcp({ projects: {} }, String.raw`C:\repo\wt`, 9302, 'C:/cfg.json', null)
    expect(next.projects['C:/repo/wt'].mcpServers.playwright).toEqual(server(9302))
  })
  it('keeps everything else in the file and in the project', () => {
    const before = { numStartups: 4, projects: { 'C:/repo/wt': { allowedTools: ['x'], mcpServers: { other: { command: 'a' } } } } }
    const next = withTaskMcp(before, 'C:/repo/wt', 9303, 'C:/cfg.json', null)
    expect(next.numStartups).toBe(4)
    expect(next.projects['C:/repo/wt'].allowedTools).toEqual(['x'])
    expect(next.projects['C:/repo/wt'].mcpServers.other).toEqual({ command: 'a' })
    expect(next.projects['C:/repo/wt'].mcpServers.playwright).toEqual(server(9303))
  })
})

describe('seedProfile', () => {
  it('copies the base profile without caches and lock files', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const root = mkdtempSync(join(tmpdir(), 'prof-'))
    const base = join(root, 'base')
    mkdirSync(join(base, 'Default', 'Cache'), { recursive: true })
    mkdirSync(join(base, 'Default', 'Network'), { recursive: true })
    writeFileSync(join(base, 'Default', 'Network', 'Cookies'), 'c')
    writeFileSync(join(base, 'Default', 'Cache', 'big'), 'x')
    writeFileSync(join(base, 'SingletonLock'), 'l')
    writeFileSync(join(base, 'Local State'), '{}')
    const target = join(root, 'task')
    expect(await seedProfile(base, target)).toBe(true)
    expect(existsSync(join(target, 'Default', 'Network', 'Cookies'))).toBe(true)
    expect(existsSync(join(target, 'Local State'))).toBe(true)
    expect(existsSync(join(target, 'Default', 'Cache'))).toBe(false)
    expect(existsSync(join(target, 'SingletonLock'))).toBe(false)
    expect(await seedProfile(base, target)).toBe(false)
    rmSync(root, { recursive: true, force: true })
  })

  it('does not copy the open tabs of the base profile', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { tmpdir } = await import('node:os')
    const root = mkdtempSync(join(tmpdir(), 'prof-'))
    const base = join(root, 'base')
    mkdirSync(join(base, 'Default', 'Sessions'), { recursive: true })
    writeFileSync(join(base, 'Default', 'Sessions', 'Tabs_1'), 'http://localhost:8080')
    writeFileSync(join(base, 'Default', 'Current Tabs'), 'http://localhost:8080')
    writeFileSync(join(base, 'Default', 'Last Session'), 'http://localhost:8080')
    writeFileSync(join(base, 'Default', 'Preferences'), '{}')
    const target = join(root, 'task')
    expect(await seedProfile(base, target)).toBe(true)
    expect(existsSync(join(target, 'Default', 'Preferences'))).toBe(true)
    expect(existsSync(join(target, 'Default', 'Sessions'))).toBe(false)
    expect(existsSync(join(target, 'Default', 'Current Tabs'))).toBe(false)
    expect(existsSync(join(target, 'Default', 'Last Session'))).toBe(false)
    rmSync(root, { recursive: true, force: true })
  })
})

describe('writeTaskMcpFile', () => {
  it('writes a Playwright server for the task Chrome and returns its path', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mcp-'))
    const file = writeTaskMcpFile(join(dir, 'mcp'), 'ACAPP-1', 9310, 'C:/cfg.json', null)
    expect(file).toBe(join(dir, 'mcp', 'ACAPP-1.json'))
    expect(JSON.parse(readFileSync(file!, 'utf8')).mcpServers.playwright.args).toEqual([
      '-y',
      '@playwright/mcp@0.0.86',
      '--config',
      'C:/cfg.json',
      '--cdp-endpoint',
      'http://localhost:9310'
    ])
    rmSync(dir, { recursive: true, force: true })
  })
})

describe('taskMcpArgs', () => {
  it('passes the config last so the variadic flag cannot swallow the prompt', () => {
    expect(taskMcpArgs(['--bg', '--name', 'A-1', 'go'], 'C:/m/A-1.json')).toEqual(['--bg', '--name', 'A-1', 'go', '--mcp-config', 'C:/m/A-1.json'])
    expect(taskMcpArgs(['--bg'], null)).toEqual(['--bg'])
  })
})
