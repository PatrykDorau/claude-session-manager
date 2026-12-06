import { dialog, type BrowserWindow } from 'electron'
import { rmSync, existsSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { join as joinPath } from 'node:path'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { killProcess } from '../core/processes'
import { type HandoffSize } from '../orchestrator/handoffsize'
import { collectDigests, ensureGuide, dayStamp, parseInsights, applyProposal, isInsightsDue, dismissedList, withDismissed, latestDay, reportDay, migrateFactoryDir, aggregateDay, expiredDayFiles, recentDayFiles, isEmptyInsights, storedInsights, appliedList, withProposalStates, type InsightsProposal, type DayMetrics, type Incident } from './insights'
import type { InsightsReport } from '../../renderer/src/types'
import { projectsDir } from '../core/paths'
import { parseBgId, scoreArgs, insightsTestArgs } from '../tasks/tasks'
import type { State } from '../core/store'

export const INSIGHTS_DIR = joinPath(homedir(), '.claude', 'insights')
export const LEGACY_FACTORY_DIR = joinPath(homedir(), '.claude', 'factory')
export const INSIGHTS_WINDOW = 24 * 3_600_000
export const INSIGHTS_TIMEOUT = 15 * 60_000
export const INSIGHTS_CHECK = 3_600_000
export const insightsPath = (...parts: string[]): string => joinPath(INSIGHTS_DIR, ...parts)

export const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

export interface InsightsDeps {
  getState: () => State
  setInsightsLastRun: (at: number) => void
  getDashboardWindow: () => BrowserWindow | null
  sendToDashboard: (channel: string, ...args: unknown[]) => void
  listDir: (dir: string) => string[]
  readText: (file: string) => string | null
  resolveClaudeExe: () => string | null
  spawnBackground: (exe: string, cwd: string, args: string[], isOrchestrated?: boolean) => Promise<string>
  waitForSessionId: (shortId: string, timeoutMs: number) => Promise<string | null>
  findHandoff: (ticket: string) => string | null
  handoffSizeOf: (path: string) => HandoffSize | null
  refreshAgents: () => Promise<void>
  rescanAndPush: () => Promise<void>
}

/** The insights loop: daily scoring run, report, and applying/testing proposals. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export const createInsights = (deps: InsightsDeps) => {
  const {
    getState,
    setInsightsLastRun,
    getDashboardWindow,
    sendToDashboard,
    listDir,
    readText,
    resolveClaudeExe,
    spawnBackground,
    waitForSessionId,
    findHandoff,
    handoffSizeOf,
    refreshAgents,
    rescanAndPush
  } = deps

  let isInsightsRunning = false
  let insightsError: string | null = null

  const pushInsights = (): void => sendToDashboard('insights-changed')

  const runScoring = (exe: string, day: string): Promise<{ error: string | null }> =>
    new Promise((resolve) => {
      const env = { ...process.env }
      delete env.NO_COLOR
      let errorText = ''
      let output = ''
      let isTimedOut = false
      const p = spawn(exe, scoreArgs(day, homedir().replace(/\\/g, '/')), {
        cwd: INSIGHTS_DIR,
        shell: false,
        windowsHide: true,
        env,
        stdio: ['ignore', 'pipe', 'pipe']
      })
      p.stdout?.on('data', (d: Buffer) => {
        output += d.toString()
      })
      const timer = setTimeout(() => {
        isTimedOut = true
        if (p.pid) void killProcess(p.pid, true)
        else p.kill()
      }, INSIGHTS_TIMEOUT)
      p.stderr?.on('data', (d: Buffer) => {
        errorText = (errorText + d.toString()).slice(-2000)
      })
      p.on('error', (e) => {
        clearTimeout(timer)
        resolve({ error: e.message })
      })
      p.on('close', (code) => {
        clearTimeout(timer)
        if (isTimedOut) return resolve({ error: 'The scoring run did not finish within 15 min' })
        if (code === 0 && output.trim()) {
          const parsed = parseInsights(output, { home: homedir(), day, applied: insightsApplied(), dismissed: insightsDismissed() })
          if (isEmptyInsights(parsed)) return resolve({ error: 'The analysis returned no usable JSON' })
          writeDayJson('findings', day, parsed)
        }
        resolve({ error: code === 0 ? null : errorText.trim().split(/\r?\n/).pop() || `claude exited with code ${code}` })
      })
    })

  const pruneInsights = (day: string): void => {
    for (const dir of ['metrics', 'incidents', 'findings']) {
      for (const name of expiredDayFiles(listDir(insightsPath(dir)), day)) {
        try {
          if (statSync(insightsPath(dir, name)).isFile()) rmSync(insightsPath(dir, name), { force: true })
        } catch (e) {
          console.error('[insights] prune failed:', name, e)
        }
      }
    }
  }

  const writeDayJson = (dir: string, day: string, value: unknown): void => {
    mkdirSync(insightsPath(dir), { recursive: true })
    writeFileSync(insightsPath(dir, `${day}.json`), JSON.stringify(value, null, 2), 'utf8')
  }

  const runInsights = async (): Promise<{ error: string | null }> => {
    if (isInsightsRunning) return { error: 'Insights is already running' }
    const exe = resolveClaudeExe()
    if (!exe) return { error: 'claude.exe not found' }
    isInsightsRunning = true
    pushInsights()
    const now = Date.now()
    const day = dayStamp(new Date(now))
    let result: { error: string | null } = { error: null }
    try {
      migrateFactoryDir(LEGACY_FACTORY_DIR, INSIGHTS_DIR)
      ensureGuide(insightsPath('guide.md'))
      if (!existsSync(insightsPath('dismissed.json'))) writeFileSync(insightsPath('dismissed.json'), '[]', 'utf8')
      const sizeOf = (ticket: string): HandoffSize | null => {
        const handoff = findHandoff(ticket)
        return handoff ? handoffSizeOf(handoff) : null
      }
      pruneInsights(day)
      const collected = await collectDigests(projectsDir(), now - INSIGHTS_WINDOW, sizeOf, homedir())
      if (collected.digests.length) {
        writeDayJson('metrics', day, aggregateDay(day, collected.digests))
        writeDayJson('incidents', day, collected.incidents)
        result = await runScoring(exe, day)
      }
    } catch (e) {
      result = { error: e instanceof Error ? e.message : String(e) }
    } finally {
      setInsightsLastRun(now)
      insightsError = result.error
      isInsightsRunning = false
      pushInsights()
    }
    return result
  }

  const checkInsights = (): void => {
    if (isInsightsDue(getState().insightsLastRun, Date.now())) void runInsights()
  }

  const insightsDay = (): string | null => latestDay(listDir(insightsPath('findings')))

  const insightsResult = (day: string | null) => (day ? storedInsights(readJson(insightsPath('findings', `${day}.json`)), homedir()) : null)

  const insightsProposal = (id: string): InsightsProposal | null => insightsResult(insightsDay())?.proposals.find((p) => p.id === id) ?? null

  const insightsDismissed = (): ReturnType<typeof dismissedList> => dismissedList(readJson(insightsPath('dismissed.json')))

  const insightsApplied = (): ReturnType<typeof appliedList> => appliedList(readJson(insightsPath('applied.json')))

  const insightsReport = (): InsightsReport => {
    const result = insightsResult(insightsDay())
    const day = reportDay(listDir(insightsPath('findings')), listDir(insightsPath('metrics')))
    const incidents = day ? readJson(insightsPath('incidents', `${day}.json`)) : null
    return {
      day,
      result: result ? withProposalStates(result, insightsDismissed(), insightsApplied()) : null,
      history: recentDayFiles(listDir(insightsPath('metrics'))).flatMap((name) => {
        const metrics = readJson(insightsPath('metrics', name))
        return metrics ? [metrics as DayMetrics] : []
      }),
      incidents: Array.isArray(incidents) ? (incidents as Incident[]) : [],
      applied: insightsApplied(),
      isRunning: isInsightsRunning,
      lastRun: getState().insightsLastRun,
      lastError: insightsError
    }
  }

  const confirmInsights = async (p: InsightsProposal): Promise<boolean> => {
    const options = {
      type: 'question' as const,
      buttons: ['Cancel', 'Apply'],
      defaultId: 0,
      cancelId: 0,
      title: 'Claude Cockpit',
      message: `Apply "${p.title}"?`,
      detail: `${p.target}\n\n${p.why}\n\n- ${p.find}\n\n+ ${p.replace}`
    }
    const win = getDashboardWindow()
    const parent = win && !win.isDestroyed() ? win : null
    const answer = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
    return answer.response === 1
  }

  const applyInsightsProposal = async (id: string): Promise<{ error: string | null }> => {
    const p = insightsProposal(id)
    if (!p) return { error: 'Proposal not found' }
    if (insightsApplied().some((a) => a.id === id)) return { error: 'Already applied' }
    if (!(await confirmInsights(p))) return { error: 'cancelled' }
    const text = readText(p.target)
    if (text === null) return { error: `Cannot read ${p.target}` }
    const result = applyProposal(text, p)
    if ('error' in result) return { error: result.error }
    try {
      writeFileSync(p.target, result.text, 'utf8')
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
    let recordError: string | null = null
    try {
      const entry = { id: p.id, target: p.target, title: p.title, day: dayStamp(new Date()), metric: p.metric }
      const stored = readJson(insightsPath('applied.json'))
      mkdirSync(INSIGHTS_DIR, { recursive: true })
      writeFileSync(insightsPath('applied.json'), JSON.stringify([...(Array.isArray(stored) ? stored : []), entry], null, 2), 'utf8')
    } catch (e) {
      recordError = `Applied, but not recorded in applied.json: ${e instanceof Error ? e.message : String(e)}`
    }
    pushInsights()
    return { error: recordError }
  }

  const dismissInsightsProposal = (id: string): { error: string | null } => {
    const p = insightsProposal(id)
    if (!p) return { error: 'Proposal not found' }
    try {
      mkdirSync(INSIGHTS_DIR, { recursive: true })
      writeFileSync(insightsPath('dismissed.json'), JSON.stringify(withDismissed(insightsDismissed(), p), null, 2), 'utf8')
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) }
    }
    pushInsights()
    return { error: null }
  }

  const testInsightsProposal = async (id: string): Promise<{ error: string | null; sessionId?: string }> => {
    const p = insightsProposal(id)
    if (!p) return { error: 'Proposal not found' }
    const exe = resolveClaudeExe()
    if (!exe) return { error: 'claude.exe not found' }
    const out = await spawnBackground(exe, joinPath(homedir(), '.claude'), insightsTestArgs(p))
    const shortId = parseBgId(out)
    if (!shortId) return { error: out.trim().split(/\r?\n/).pop() || 'claude did not start' }
    const sessionId = (await waitForSessionId(shortId, 10000)) ?? shortId
    void refreshAgents().then(rescanAndPush)
    return { error: null, sessionId }
  }
  return { pushInsights, runScoring, pruneInsights, writeDayJson, runInsights, checkInsights, insightsDay, insightsResult, insightsProposal, insightsDismissed, insightsApplied, insightsReport, confirmInsights, applyInsightsProposal, dismissInsightsProposal, testInsightsProposal }
}
