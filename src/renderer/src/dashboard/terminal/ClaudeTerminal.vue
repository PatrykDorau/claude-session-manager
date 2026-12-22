<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, onActivated, nextTick } from 'vue'
import '@xterm/xterm/css/xterm.css'
import type { MissingFolder, SessionDetail, TerminalMode } from '../../types'
import { isQuickExit } from '../dashboard'
import { missingFolderText } from './missingfolder'
import { acquireTerminal, releaseTerminal, showTerminalIn, startHeartbeat, syncPtySize } from './terminalpool'
import { RECONNECT_LIMIT_MS } from './reconnect'
import { subscribePrintDue } from './printdue'
import { MODE_SETTLE_MS, isModeSettling, isTakeOverOpenable } from './printpoll'
import PrintRunView from './PrintRunView.vue'

const props = defineProps<{ sessionId: string; projectName: string; isAutoResume?: boolean; sleptAt?: number | null; isSideRun?: boolean }>()
const emit = defineEmits<{ mode: [mode: TerminalMode | null]; exited: []; focusVscode: [] }>()

const mode = ref<TerminalMode | null>(null)
const isBusy = ref(false)
const error = ref<string | null>(null)
const detail = ref<SessionDetail | null>(null)
const host = ref<HTMLDivElement | null>(null)
const endedCode = ref<number | null>(null)

const shared = acquireTerminal(props.sessionId)
let observer: ResizeObserver | null = null

const setMode = (next: TerminalMode | null): void => {
  mode.value = next
  emit('mode', next)
}

const FIT_DELAY_MS = 120
const RETRY_AFTER_DETACH_MS = 5000
const RETRY_DELAY_MS = 2000
let fitTimer: ReturnType<typeof setTimeout> | null = null
let retryTimer: ReturnType<typeof setTimeout> | null = null

const isVisible = (): boolean => !!host.value?.clientWidth && !!host.value.clientHeight
const adopt = (): void => {
  if (host.value && isVisible()) showTerminalIn(shared, host.value)
}
const fitTerminal = (): void => {
  if (!isVisible() || shared.element.parentElement !== host.value) return
  const next = shared.fit.proposeDimensions()
  if (!next || (next.cols === shared.term.cols && next.rows === shared.term.rows)) return
  shared.fit.fit()
  syncPtySize(shared, props.sessionId)
}
const scheduleFit = (): void => {
  if (fitTimer) clearTimeout(fitTimer)
  fitTimer = setTimeout(fitTerminal, FIT_DELAY_MS)
}
const attachWhenVisible = async (): Promise<void> => {
  if (mode.value !== 'attach' || !shared.isWaitingToAttach || isBusy.value) return
  if (document.visibilityState !== 'visible' || !isVisible()) return
  shared.isWaitingToAttach = false
  const current = await window.api.terminalMode(props.sessionId)
  if (shared.isAttached) return
  if (current === 'attach') {
    await resumeHere()
    return
  }
  if (current === 'elsewhere' && Date.now() - shared.detachedAt < RETRY_AFTER_DETACH_MS) {
    shared.detachedAt = 0
    shared.isWaitingToAttach = true
    retryTimer = setTimeout(retryAttach, RETRY_DELAY_MS)
    return
  }
  setMode(current)
  await loadDetail()
}
const retryAttach = (): void => {
  retryTimer = null
  void attachWhenVisible()
}
const onHostResize = (): void => {
  adopt()
  scheduleFit()
  void attachWhenVisible()
}
const onDetach = (): void => {
  void attachWhenVisible()
}
shared.onDetach.add(onDetach)
const onStop = (): void => {
  if (retryTimer) clearTimeout(retryTimer)
  retryTimer = null
  setMode('resume')
  void loadDetail()
}
shared.onStop.add(onStop)
const onAttach = async (): Promise<void> => {
  error.value = null
  endedCode.value = null
  if (mode.value !== 'attach') {
    setMode('attach')
    await nextTick()
    adopt()
    watchHost()
  }
  fitTerminal()
}
shared.onAttach.add(onAttach)
const watchHost = (): void => {
  if (observer || !host.value) return
  observer = new ResizeObserver(onHostResize)
  observer.observe(host.value)
}
const onExit = (code: number): void => {
  if (isQuickExit(shared.openedAt, Date.now())) endedCode.value = code
  else emit('exited')
}
shared.onExit.add(onExit)

onActivated(() => {
  adopt()
  fitTerminal()
  if (isVisible()) shared.term.focus()
  void attachWhenVisible()
})

const createTerminal = async (): Promise<{ cols: number; rows: number }> => {
  await nextTick()
  if (host.value && (isVisible() || !shared.element.parentElement))
    showTerminalIn(shared, host.value)
  if (isVisible()) {
    shared.fit.fit()
    syncPtySize(shared, props.sessionId)
  }
  watchHost()
  if (isVisible()) shared.term.focus()
  return { cols: shared.term.cols, rows: shared.term.rows }
}

const runAttached = async (start: (cols: number, rows: number) => Promise<{ error: string | null }>): Promise<boolean> => {
  isBusy.value = true
  error.value = null
  endedCode.value = null
  shared.isWaitingToAttach = false
  mode.value = 'attach'
  emit('mode', null)
  try {
    const size = await createTerminal()
    if (shared.isAttached) {
      emit('mode', 'attach')
      return true
    }
    const result = await start(size.cols, size.rows)
    error.value = result.error
    shared.openedAt = Date.now()
    shared.isAttached = !result.error
    if (!result.error) emit('mode', 'attach')
    return !result.error
  } catch (e) {
    error.value = String(e)
    return false
  } finally {
    isBusy.value = false
  }
}

const missingFolder = ref<MissingFolder | null>(null)
const isRestoring = ref(false)
const restoreError = ref<string | null>(null)
const missingText = computed(() => (missingFolder.value ? missingFolderText(missingFolder.value) : null))

const openHere = async (cols: number, rows: number): Promise<{ error: string | null }> => {
  const result = await window.api.openTerminal(props.sessionId, cols, rows)
  missingFolder.value = result.missingFolder ?? null
  return result
}
const resumeHere = async (): Promise<boolean> => {
  const isOpened = await runAttached(openHere)
  if (missingFolder.value) {
    error.value = null
    setMode('resume')
  }
  return isOpened
}
const restoreFolder = async (): Promise<void> => {
  isRestoring.value = true
  restoreError.value = null
  try {
    const result = await window.api.restoreWorktree(props.sessionId)
    restoreError.value = result.error
    if (result.error) return
    missingFolder.value = null
    await resumeHere()
  } catch (e) {
    restoreError.value = String(e)
  } finally {
    isRestoring.value = false
  }
}
const takeOver = (): Promise<boolean> => runAttached((cols, rows) => window.api.takeOver(props.sessionId, cols, rows))
const takeOverInteractive = async (): Promise<void> => {
  const isDone = await runAttached((cols, rows) => window.api.takeOverInteractive(props.sessionId, cols, rows))
  if (!isDone && error.value === 'cancelled') {
    error.value = null
    setMode('external')
  }
}

const isReconnecting = ref(shared.reconnectingSince !== null)
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
const runListener = (cb: () => void): void => cb()
const reattach = async (): Promise<void> => {
  if (shared.reconnectingSince === null) return
  shared.reconnectingSince = null
  shared.onReconnect.forEach(runListener)
  window.api.closeTerminal(props.sessionId)
  shared.isAttached = false
  await resumeHere()
}
const onReconnect = (): void => {
  isReconnecting.value = shared.reconnectingSince !== null
  if (reconnectTimer) clearTimeout(reconnectTimer)
  reconnectTimer = isReconnecting.value ? setTimeout(reattach, RECONNECT_LIMIT_MS) : null
}
shared.onReconnect.add(onReconnect)
onReconnect()

const paste = (text: string): void => {
  if (mode.value !== 'attach') return
  window.api.writeTerminal(props.sessionId, `\x1b[200~${text}\x1b[201~`)
  shared.term.focus()
}

const resumeWhenAsked = (isAsked: boolean | undefined): void => {
  if (isAsked && mode.value === 'resume') void resumeHere()
}
watch(() => props.isAutoResume, resumeWhenAsked)

const focusTerminal = (): boolean => {
  if (mode.value !== 'attach') return false
  adopt()
  if (shared.element.parentElement !== host.value) return false
  shared.term.textarea?.focus({ preventScroll: true })
  return true
}

defineExpose({ takeOver, paste, refit: fitTerminal, focus: focusTerminal })

const lastReply = computed(() => {
  const text = [...(detail.value?.messages ?? [])].reverse().find((m) => m.role === 'assistant')?.text.trim() ?? ''
  return text.length > 320 ? `${text.slice(0, 319)}…` : text
})

const sleepLabel = computed(() =>
  props.sleptAt ? `Asleep after ${window.api.getSettings().sleepAfterHours} h without activity` : null
)

const loadDetail = async (): Promise<void> => {
  detail.value = await window.api.getSessionDetail(props.sessionId)
}

const resumeIfTakeOverDue = async (): Promise<boolean> => {
  if (!(await window.api.consumePrintTakeOver(props.sessionId))) return false
  await resumeHere()
  return true
}
let settleTimer: ReturnType<typeof setTimeout> | null = null
let isUnmounted = false
const settlePrintMode = async (attempt: number): Promise<void> => {
  settleTimer = null
  if (mode.value !== 'print') return
  const next = await window.api.terminalMode(props.sessionId)
  if (isUnmounted || mode.value !== 'print') return
  if (isModeSettling(next, attempt)) {
    const retry = (): void => {
      void settlePrintMode(attempt + 1)
    }
    settleTimer = setTimeout(retry, MODE_SETTLE_MS)
    return
  }
  if (isTakeOverOpenable(next) && (await resumeIfTakeOverDue())) return
  if (next === 'print' || mode.value !== 'print') return
  setMode(next)
  await loadDetail()
}
const onPrintFinished = (): void => {
  void settlePrintMode(0)
}
const runTakeOverDue = (): void => {
  void resumeIfTakeOverDue()
}
const unsubscribePrintDue = subscribePrintDue(props.sessionId, runTakeOverDue)

onMounted(async () => {
  startHeartbeat()
  document.addEventListener('visibilitychange', attachWhenVisible)
  if (shared.isAttached) {
    setMode('attach')
    await createTerminal()
    return
  }
  if (await resumeIfTakeOverDue()) return
  const initial = await window.api.terminalMode(props.sessionId)
  if (initial === 'attach') {
    mode.value = 'attach'
    await nextTick()
  }
  if (initial === 'attach' && !isVisible()) {
    shared.isWaitingToAttach = true
    setMode('attach')
    watchHost()
    return
  }
  if (initial === 'attach' || (initial === 'resume' && props.isAutoResume)) {
    await resumeHere()
    return
  }
  setMode(initial)
  await loadDetail()
})

onBeforeUnmount(() => {
  isUnmounted = true
  document.removeEventListener('visibilitychange', attachWhenVisible)
  unsubscribePrintDue()
  observer?.disconnect()
  if (fitTimer) clearTimeout(fitTimer)
  if (retryTimer) clearTimeout(retryTimer)
  if (settleTimer) clearTimeout(settleTimer)
  if (reconnectTimer) clearTimeout(reconnectTimer)
  shared.onReconnect.delete(onReconnect)
  shared.onExit.delete(onExit)
  shared.onDetach.delete(onDetach)
  shared.onStop.delete(onStop)
  shared.onAttach.delete(onAttach)
  releaseTerminal(props.sessionId)
})
</script>

<template>
  <div class="tw">
    <div v-show="mode === 'attach'" ref="host" class="xterm-host" />
    <div v-if="mode === 'attach' && isReconnecting && !isBusy" class="reconnect" role="status">
      <span class="spin" />Claude Code restarted (update) — reconnecting…
      <button class="db ghost" @click="reattach">Reconnect now</button>
    </div>
    <div v-if="mode === 'attach' && (isBusy || error || endedCode !== null)" class="overlay">
      <span v-if="isBusy" class="muted"><span class="spin" />Attaching to the session…</span>
      <span v-else-if="error" class="warn">{{ error }}</span>
      <span v-else class="warn">
        The session closed right after attaching (code {{ endedCode }}).
        <button class="db ghost" @click="emit('exited')">Retry</button>
      </span>
    </div>

    <PrintRunView v-if="mode === 'print'" :session-id="sessionId" :is-side-run="isSideRun" @finished="onPrintFinished" />

    <div v-if="mode && mode !== 'attach' && mode !== 'print'" class="idle">
      <div class="card">
        <div class="prompt">
          <span class="dollar">$</span>
          {{ mode === 'resume' ? 'claude --resume' : 'claude attach' }} <span class="dim">{{ (mode === 'resume' ? sessionId : (detail?.agentId ?? sessionId)).slice(0, 8) }}</span>
        </div>
        <template v-if="mode === 'resume' && missingText">
          <p class="warn">{{ missingText.message }}</p>
          <p v-if="missingText.warning">{{ missingText.warning }}</p>
          <p v-if="restoreError" class="warn">{{ restoreError }}</p>
          <div v-if="missingText.button && !restoreError" class="acts">
            <button class="db" :disabled="isRestoring" @click="restoreFolder">
              <span v-if="isRestoring" class="spin" />{{ missingText.button }}
            </button>
          </div>
        </template>
        <p v-else-if="mode === 'resume' && sleepLabel" class="dim">{{ sleepLabel }}</p>
        <p v-if="mode === 'resume' && !missingText">This session is closed. Open it here to continue the conversation in this terminal.</p>
        <p v-else-if="mode === 'elsewhere'">
          This session is open in VS Code. Opening it here moves it to the dashboard; Claude keeps working and
          "Open in VS Code" moves it back.
        </p>
        <p v-else-if="mode === 'external'">
          This session runs in another terminal ({{ projectName }}). Take over moves it here: it continues in this terminal
          with the whole conversation.
        </p>
        <div class="acts">
          <button v-if="mode === 'resume' && (!missingText?.button || restoreError)" class="db" @click="resumeHere">Open session here</button>
          <button v-if="mode === 'elsewhere'" class="db" @click="takeOver">Open session here</button>
          <button v-if="mode === 'external'" class="db" :disabled="isBusy" @click="takeOverInteractive">Take over here</button>
          <button v-if="mode === 'elsewhere'" class="db ghost" @click="emit('focusVscode')">Focus in VS Code</button>
        </div>
        <p v-if="lastReply" class="last"><span class="dim">Last reply</span>{{ lastReply }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.tw {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-editor);
}
.xterm-host :deep(.pool-term) {
  width: 100%;
  height: 100%;
}
.xterm-host {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  padding: 6px 0 0 8px;
}
.overlay {
  position: absolute;
  top: 8px;
  right: 12px;
  font-size: 11px;
}
.reconnect {
  position: absolute;
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: var(--bg-2);
  border: 1px solid var(--bg-4);
  border-radius: 6px;
  font-size: 12px;
  color: var(--text-2);
}
.readonly {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.idle {
  flex: 1;
  min-height: 0;
  display: grid;
  place-items: center;
  padding: 24px;
  overflow-y: auto;
}
.card {
  width: min(560px, 100%);
  padding: 18px 20px;
  background: var(--bg-editor);
  border: 1px solid var(--bg-4);
  border-radius: 10px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--text-2);
}
.prompt {
  margin-bottom: 10px;
  font: 13px var(--font-mono);
  color: var(--text);
}
.dollar {
  color: var(--accent);
}
.dim {
  color: var(--text-4);
}
.card p {
  margin: 0 0 14px;
}
.acts {
  display: flex;
  gap: 8px;
}
.card .last {
  margin: 16px 0 0;
  padding-top: 12px;
  border-top: 1px solid var(--bg-4);
  font-size: 12px;
  white-space: pre-wrap;
  color: var(--text-3);
}
.card .last .dim {
  display: block;
  margin-bottom: 4px;
  font-size: 11px;
}
.muted {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-3);
}
.warn {
  color: var(--warn);
}
.spin {
  width: 10px;
  height: 10px;
  border: 2px solid var(--line-2);
  border-top-color: var(--accent);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
.db {
  font: 600 12px var(--font-ui);
  background: var(--accent);
  color: var(--on-accent);
  border: 1px solid var(--accent);
  border-radius: 6px;
  padding: 6px 14px;
  cursor: pointer;
}
.db.ghost {
  background: none;
  color: var(--text-2);
  border-color: var(--line-2);
}
.db.ghost:hover {
  color: var(--text);
}
</style>
