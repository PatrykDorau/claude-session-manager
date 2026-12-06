<script setup lang="ts">
import { ref, onMounted, onActivated, onBeforeUnmount, nextTick } from 'vue'
import '@xterm/xterm/css/xterm.css'
import { acquireTerminal, releaseTerminal, showTerminalIn, startHeartbeat, syncPtySize } from './terminalpool'

const props = defineProps<{ termId: string; ticketKey: string }>()
const emit = defineEmits<{ exited: [] }>()

const host = ref<HTMLDivElement | null>(null)
const error = ref<string | null>(null)
const shared = acquireTerminal(props.termId)
let observer: ResizeObserver | null = null

const isVisible = (): boolean => !!host.value?.clientWidth && !!host.value.clientHeight
const fitTerminal = (): void => {
  if (!host.value || !isVisible()) return
  showTerminalIn(shared, host.value)
  const next = shared.fit.proposeDimensions()
  if (!next || (next.cols === shared.term.cols && next.rows === shared.term.rows)) return
  shared.fit.fit()
  syncPtySize(shared, props.termId)
}
const onExit = (): void => emit('exited')
shared.onExit.add(onExit)

const focusTerminal = (): void => {
  fitTerminal()
  if (isVisible()) shared.term.focus()
}
onActivated(focusTerminal)

const openClaude = async (): Promise<void> => {
  await nextTick()
  if (host.value) showTerminalIn(shared, host.value)
  if (isVisible()) shared.fit.fit()
  const result = await window.api.openTaskClaude(props.ticketKey, props.termId, shared.term.cols, shared.term.rows)
  error.value = result.error
  shared.isAttached = !result.error
  shared.openedAt = Date.now()
  if (host.value) {
    observer = new ResizeObserver(fitTerminal)
    observer.observe(host.value)
  }
  focusTerminal()
}

onMounted(() => {
  startHeartbeat()
  void openClaude()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  shared.onExit.delete(onExit)
  releaseTerminal(props.termId)
})
</script>

<template>
  <div class="tw">
    <div ref="host" class="xterm-host" />
    <div v-if="error" class="overlay warn">{{ error }}</div>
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
.warn {
  color: var(--warn);
}
</style>
