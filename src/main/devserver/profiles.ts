import { existsSync, writeFileSync } from 'node:fs'
import { DEFAULT_SERVER_COMMAND } from './devserver'
import { stvOptions, webOptions, mergeEnvLocal, type StvChoice } from './serverprofile'
import type { ServerProfile } from '../../renderer/src/types'
import { join as joinPath, resolve as resolvePath } from 'node:path'
import { runGit } from '../core/processes'
import { parseWorktreeRoot } from '../git/worktree'
import { readText, listDir } from '../core/fsutil'

export const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
export const CHROME_PROFILE = 'C:\\Chrome dev session'
export const CHROME_DEBUG_PORT = 9222
export const STV_PLATFORMS = ['web', 'browser', 'tizen', 'lg', 'hisense']
export const STV_RESOLUTIONS = ['1280x720', '1920x1080']

export const repoNameOf = (cwd: string): string => {
  const root = parseWorktreeRoot(readText(joinPath(cwd, '.git')) ?? '') ?? cwd
  return root.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? root
}

export const SERVER_KINDS: ServerProfile['kind'][] = ['stv', 'web', 'custom']
export const asServerKind = (value: unknown): ServerProfile['kind'] | null =>
  SERVER_KINDS.find((k) => k === value) ?? null

/** The dev-server choices for a repo: detected kind, tenants/environments, and the saved choice and command. */
export const serverProfile = (
  serverCommands: Record<string, string>,
  cwd: string,
  wantedKind: ServerProfile['kind'] | null = null
): ServerProfile => {
  const repo = repoNameOf(cwd)
  const saved = parseChoice(serverCommands[`${repo}#choice`])
  const configDir = joinPath(cwd, 'config')
  const stvDirs = Object.fromEntries(
    listDir(configDir)
      .filter((d) => !d.startsWith('.'))
      .map((d) => [d, listDir(joinPath(configDir, d))])
  )
  const stv = stvOptions(stvDirs)
  const web = webOptions(listDir(cwd))
  const detected: ServerProfile['kind'] = stv.tenants.length ? 'stv' : web.tenants.length ? 'web' : 'custom'
  const kind = wantedKind ?? asServerKind(serverCommands[`${repo}#kind`]) ?? detected
  const options = kind === 'stv' ? stv : kind === 'web' ? web : { tenants: [], environments: [] }
  return {
    kind,
    tenants: options.tenants,
    environments: options.environments,
    platforms: kind === 'stv' ? STV_PLATFORMS : [],
    resolutions: kind === 'stv' ? STV_RESOLUTIONS : [],
    choice: {
      tenant: saved?.tenant && options.tenants.includes(saved.tenant) ? saved.tenant : (options.tenants[0] ?? ''),
      environment:
        saved?.environment && options.environments.includes(saved.environment)
          ? saved.environment
          : options.environments.includes('dev')
            ? 'dev'
            : (options.environments[0] ?? ''),
      platform: saved?.platform ?? 'web',
      resolution: saved?.resolution ?? '1280x720'
    },
    command: serverCommands[repo] ?? DEFAULT_SERVER_COMMAND,
    isWorktree: parseWorktreeRoot(readText(joinPath(cwd, '.git')) ?? '') !== null
  }
}

export const parseChoice = (text: string | undefined): StvChoice | null => {
  try {
    const o = text ? JSON.parse(text) : null
    return o && typeof o === 'object' ? (o as StvChoice) : null
  } catch {
    return null
  }
}

export const isHttpsIn = (text: string): boolean => /^\s*VUE_APP_DEV_SERVER_HTTPS\s*=\s*true\s*$/m.test(text)

export const prepareWebEnv = (cwd: string, choice: StvChoice): { error: string | null; isHttps: boolean } => {
  const root = parseWorktreeRoot(readText(joinPath(cwd, '.git')) ?? '')
  if (!root) return { error: 'Tenant switching writes .env.local, so it only runs in a ticket worktree', isHttps: false }
  const tenantEnv = readText(joinPath(cwd, `.env.${choice.tenant}-${choice.environment}`))
  if (tenantEnv === null) return { error: `No .env.${choice.tenant}-${choice.environment} in the worktree`, isHttps: false }
  const merged = mergeEnvLocal(readText(joinPath(root, '.env.local')) ?? '', tenantEnv)
  writeFileSync(joinPath(cwd, '.env.local'), merged, 'utf8')
  return { error: null, isHttps: isHttpsIn(merged) }
}

export const prepareRevSync = async (cwd: string): Promise<void> => {
  if (!existsSync(joinPath(cwd, 'node_modules', 'git-rev-sync'))) return
  const linked = /^gitdir:\s*(.+)$/m.exec(readText(joinPath(cwd, '.git')) ?? '')?.[1]?.trim()
  const gitDir = linked ? resolvePath(cwd, linked) : null
  const branch = gitDir ? /^ref: refs\/heads\/(.+)$/m.exec(readText(joinPath(gitDir, 'HEAD')) ?? '')?.[1]?.trim() : null
  if (!gitDir || !branch || existsSync(joinPath(gitDir, 'refs', 'heads', branch))) return
  const head = await runGit(cwd, ['rev-parse', 'HEAD'])
  if (!head.isOk) return
  try {
    writeFileSync(joinPath(gitDir, 'packed-refs'), `${head.out.trim()} refs/heads/${branch}\n`, 'utf8')
  } catch {
    return
  }
}
