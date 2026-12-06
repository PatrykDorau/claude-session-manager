import { spawn } from 'node:child_process'
import { cpus, freemem, totalmem } from 'node:os'

type CpuSample = { times: { user: number; nice: number; sys: number; idle: number; irq: number } }

export type SysStats = { cpu: number; ram: number; gpu: number | null }

const totalOf = (c: CpuSample): number =>
  c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq

export const cpuPercent = (prev: CpuSample[], next: CpuSample[]): number => {
  const sumOf = (list: CpuSample[], pick: (c: CpuSample) => number): number => {
    const addSample = (sum: number, c: CpuSample): number => sum + pick(c)
    return list.reduce(addSample, 0)
  }
  const idleOf = (c: CpuSample): number => c.times.idle
  const total = sumOf(next, totalOf) - sumOf(prev, totalOf)
  const idle = sumOf(next, idleOf) - sumOf(prev, idleOf)
  return total > 0 ? Math.round(((total - idle) / total) * 100) : 0
}

export const ramPercent = (total: number, free: number): number =>
  Math.round(((total - free) / total) * 100)

export const parseGpuLine = (line: string): number | null => {
  const text = line.trim()
  if (!/^\d+$/.test(text)) return null
  return Math.min(100, Number(text))
}

const isNumber = (value: number | null): value is number => value !== null

const GPU_SCRIPT =
  "while ($true) { $s = (Get-Counter '\\GPU Engine(*engtype_3D)\\Utilization Percentage' -ErrorAction SilentlyContinue).CounterSamples | Measure-Object CookedValue -Sum; [Console]::WriteLine([int]$s.Sum); Start-Sleep -Seconds 2 }"

export const watchSysStats = (
  onStats: (stats: SysStats) => void,
  intervalMs: number
): (() => void) => {
  let gpu: number | null = null
  let prev = cpus()
  const gpuProcess =
    process.platform === 'win32'
      ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', GPU_SCRIPT], {
          windowsHide: true
        })
      : null
  const readGpu = (chunk: Buffer): void => {
    const values = chunk.toString().split(/\r?\n/).map(parseGpuLine).filter(isNumber)
    if (values.length) gpu = values[values.length - 1]
  }
  const dropGpu = (): void => {
    gpu = null
  }
  gpuProcess?.stdout.on('data', readGpu)
  gpuProcess?.on('error', dropGpu)
  const tick = (): void => {
    const next = cpus()
    onStats({ cpu: cpuPercent(prev, next), ram: ramPercent(totalmem(), freemem()), gpu })
    prev = next
  }
  const timer = setInterval(tick, intervalMs)
  const stop = (): void => {
    clearInterval(timer)
    gpuProcess?.kill()
  }
  return stop
}
