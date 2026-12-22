<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onBeforeUnmount, onActivated, onDeactivated } from 'vue'
import type { AgentStep } from '../../types'
import { ago } from '../../display'
import StepList from '../sessions/StepList.vue'
import { PRINT_POLL_MS, isPollActive, isPinnedToBottom } from './printpoll'

const props = defineProps<{ sessionId: string; isSideRun?: boolean }>()
const emit = defineEmits<{ finished: [] }>()

const TICKET_KEY = /^[A-Z][A-Z0-9]+-\d+$/

const root = ref<HTMLDivElement | null>(null)
const list = ref<InstanceType<typeof StepList> | null>(null)
const steps = ref<AgentStep[] | null>(null)
const isRunning = ref(true)
const isPending = ref(false)
const isMenuOpen = ref(false)
const isPinOpen = ref(false)
const isPinned = ref(false)
const pinKey = ref('')
const error = ref<string | null>(null)
const openedAt = Date.now()
const now = ref(openedAt)

const isSide = computed(() => !!props.isSideRun || isPinned.value)
const watchedFor = computed(() => (now.value ? ago(openedAt) : ''))
const isPinKeyValid = computed(() => TICKET_KEY.test(pinKey.value.trim().toUpperCase()))

let timer: ReturnType<typeof setTimeout> | null = null
let isGone = false
let isFinishSent = false

const isHostVisible = (): boolean => !!root.value?.clientWidth && !!root.value.clientHeight
const stopTimer = (): void => {
  if (timer) clearTimeout(timer)
  timer = null
}
const scrollEl = (): HTMLElement | null => (list.value?.$el as HTMLElement | undefined) ?? null
const scrollToBottom = async (): Promise<void> => {
  await nextTick()
  const el = scrollEl()
  if (el) el.scrollTop = el.scrollHeight
}
const sendFinished = (): void => {
  if (isRunning.value || isFinishSent) return
  isFinishSent = true
  emit('finished')
}
const read = async (): Promise<void> => {
  stopTimer()
  const el = scrollEl()
  const isAtBottom = !el || isPinnedToBottom(el.scrollTop, el.clientHeight, el.scrollHeight)
  const result = await window.api.getSessionSteps(props.sessionId)
  if (isGone) return
  steps.value = result.steps
  isRunning.value = result.isRunning
  now.value = Date.now()
  if (isAtBottom) void scrollToBottom()
  sendFinished()
  schedule()
}
const schedule = (): void => {
  stopTimer()
  if (isPollActive(isHostVisible(), document.visibilityState === 'visible', isRunning.value)) timer = setTimeout(read, PRINT_POLL_MS)
}
let isShownBefore = false
const readWhenVisible = (): void => {
  const isShown = isHostVisible() && document.visibilityState === 'visible'
  const isBecameShown = isShown && !isShownBefore
  isShownBefore = isShown
  if (isBecameShown) void read()
  else if (!isShown) stopTimer()
}
const stopWhenDeactivated = (): void => {
  isShownBefore = false
  stopTimer()
}

const openMenu = (): void => {
  isMenuOpen.value = !isMenuOpen.value
  isPinOpen.value = false
}
const takeOver = async (how: 'wait' | 'now'): Promise<void> => {
  isMenuOpen.value = false
  error.value = null
  const result = await window.api.takeOverPrint(props.sessionId, how)
  if (result.error === 'cancelled') return
  if (result.error) {
    error.value = result.error
    return
  }
  isPending.value = true
  void read()
}
const cancelWait = (): void => {
  window.api.cancelPrintTakeOver(props.sessionId)
  isPending.value = false
}
const openPin = (): void => {
  isPinOpen.value = !isPinOpen.value
  isMenuOpen.value = false
}
const pin = async (): Promise<void> => {
  if (!isPinKeyValid.value) return
  error.value = null
  const result = await window.api.pinSideRun(props.sessionId, pinKey.value.trim().toUpperCase())
  if (result.error) {
    error.value = result.error
    return
  }
  isPinned.value = true
  isPinOpen.value = false
}

let observer: ResizeObserver | null = null
onMounted(async () => {
  isPending.value = await window.api.isPrintTakeOverPending(props.sessionId)
  if (isGone) return
  document.addEventListener('visibilitychange', readWhenVisible)
  if (root.value) {
    observer = new ResizeObserver(readWhenVisible)
    observer.observe(root.value)
  }
  readWhenVisible()
})
onActivated(readWhenVisible)
onDeactivated(stopWhenDeactivated)
onBeforeUnmount(() => {
  isGone = true
  stopTimer()
  observer?.disconnect()
  document.removeEventListener('visibilitychange', readWhenVisible)
})
</script>

<template>
  <div ref="root" class="print">
    <header class="phead">
      <span class="ptitle">headless run (claude -p)</span>
      <span class="state" :class="{ run: isRunning }"><i :class="{ pulse: isRunning }" />{{ isRunning ? 'running' : 'finished' }}</span>
      <span class="sub">watching {{ watchedFor }}</span>
      <span v-if="isSide" class="badge">side run</span>
      <span class="grow" />
      <span v-if="isPending" class="wait">waiting for the run to finish</span>
      <button v-if="isPending" class="db ghost" @click="cancelWait">Cancel</button>
      <button v-else class="db ghost" @click="openMenu">Take over…</button>
      <button v-if="!isSide" class="db ghost" @click="openPin">Pin to ticket…</button>
    </header>
    <div v-if="isMenuOpen" class="menu">
      <button class="db" @click="takeOver('wait')">Wait for the run to finish</button>
      <button class="db ghost" :disabled="!isRunning" @click="takeOver('now')">Stop now</button>
      <button class="db ghost" @click="isMenuOpen = false">Cancel</button>
    </div>
    <form v-if="isPinOpen" class="menu" @submit.prevent="pin">
      <input v-model="pinKey" class="pinput" placeholder="Ticket key, e.g. SOFKRS-1234" />
      <button class="db" type="submit" :disabled="!isPinKeyValid">Pin</button>
      <button class="db ghost" type="button" @click="isPinOpen = false">Cancel</button>
    </form>
    <p v-if="error" class="warn msg">{{ error }}</p>
    <p v-if="steps === null" class="muted">Loading the run…</p>
    <p v-else-if="!steps.length" class="muted">This run has no messages yet.</p>
    <StepList v-else ref="list" :steps="steps" />
  </div>
</template>

<style scoped>
.print {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-editor);
}
.phead {
  flex: none;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--line);
}
.ptitle {
  font: 600 12.5px var(--font-mono);
  color: var(--text);
}
.state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-4);
}
.state i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-5);
}
.state.run {
  color: var(--accent);
}
.state.run i {
  background: var(--accent);
}
.pulse {
  animation: pulse 1.4s ease-in-out infinite;
}
@keyframes pulse {
  50% {
    opacity: 0.3;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pulse {
    animation: none;
  }
}
.sub {
  font-size: 12px;
  color: var(--text-4);
}
.badge {
  padding: 0 8px;
  font-size: 11px;
  line-height: 18px;
  color: var(--text-3);
  border: 1px solid var(--line-2);
  border-radius: 9px;
}
.grow {
  flex: 1;
}
.wait {
  font-size: 12px;
  color: var(--text-3);
}
.menu {
  flex: none;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--line);
}
.pinput {
  flex: 1;
  min-width: 0;
  padding: 6px 8px;
  font: 12px var(--font-ui);
  color: var(--text);
  background: var(--bg-3);
  border: 1px solid var(--line-2);
  border-radius: 6px;
}
.muted {
  margin: 16px;
  font-size: 12.5px;
  color: var(--text-4);
}
.msg {
  margin: 8px 16px 0;
  font-size: 12px;
}
.warn {
  color: var(--warn);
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
.db:disabled {
  opacity: 0.5;
  cursor: default;
}
.db.ghost {
  background: none;
  color: var(--text-2);
  border-color: var(--line-2);
}
.db.ghost:hover:not(:disabled) {
  color: var(--text);
}
</style>
