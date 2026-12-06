<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import type { DevServer, MyMrs, MyTasks, Session } from '../types'
import type { DashboardPage } from './dashboard'
import { statusCounts } from './statuscounts'
import { ago } from '../display'
import { onVisible, whenVisible } from './ui/visibility'
import type { SysStats } from '../../../main/core/sysstats'

const props = defineProps<{ sessions: Session[]; servers: DevServer[]; myTasks: MyTasks; myMrs: MyMrs; isPanelPage: boolean; isDispatcherOpen: boolean; dispatcherCount: { total: number; isWaiting: boolean } }>()
const emit = defineEmits<{ open: [page: DashboardPage]; dispatcher: [] }>()

const isJumpKeyReady = window.api.isJumpKeyReady()
const now = ref(Date.now())
const sysStats = ref(window.api.getSysStats())
let timer: ReturnType<typeof setInterval> | null = null
let stopVisible: (() => void) | null = null
let stopSysStats: (() => void) | null = null
const tickNow = (): void => {
  now.value = Date.now()
}
const setSysStats = (stats: SysStats): void => {
  sysStats.value = stats
}
onMounted(() => {
  timer = setInterval(whenVisible(tickNow), 30_000)
  stopVisible = onVisible(tickNow)
  stopSysStats = window.api.onSysStats(setSysStats)
})
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  stopVisible?.()
  stopSysStats?.()
})
const sysPills = computed(() => {
  const stats = sysStats.value
  if (!stats) return []
  const pills = [
    { label: 'CPU', value: stats.cpu },
    { label: 'GPU', value: stats.gpu },
    { label: 'RAM', value: stats.ram }
  ]
  const isKnown = (p: { label: string; value: number | null }): p is { label: string; value: number } => p.value !== null
  return pills.filter(isKnown)
})
const loadLevel = (value: number): string => (value >= 85 ? 'high' : value >= 60 ? 'mid' : 'low')

const counts = computed(() => statusCounts(props.sessions, props.servers))
const syncText = (at: number | null | undefined): string => {
  void now.value
  return at ? ago(at) : 'not synced yet'
}
</script>

<template>
  <footer class="bar">
    <button v-if="counts.waiting || counts.finished" class="item" title="Open the Inbox" @click="emit('open', 'inbox')">
      <span v-if="counts.waiting" class="warn"><i />{{ counts.waiting }} need you</span>
      <span v-if="counts.waiting && counts.finished">·</span>
      <span v-if="counts.finished">{{ counts.finished }} finished</span>
    </button>
    <span class="item">{{ counts.working }} working</span>
    <button class="item" title="Show local servers" @click="emit('open', 'hosts')">{{ counts.servers }} servers</button>
    <span class="item" :title="myTasks.error ?? ''"><i v-if="myTasks.error" class="err" />Jira {{ syncText(myTasks.syncedAt) }}</span>
    <span class="item" :title="myMrs.errorDetail ?? myMrs.error ?? ''"><i v-if="myMrs.error" class="err" />GitLab {{ syncText(myMrs.syncedAt) }}</span>
    <span class="grow" />
    <span v-for="p in sysPills" :key="p.label" class="pill" :class="loadLevel(p.value)" :title="`${p.label} usage`">{{ p.label }} {{ p.value }}%</span>
    <span v-if="isJumpKeyReady" class="hint"><kbd>Ctrl+Alt+Space</kbd>next session that needs you</span>
    <button class="hint item" :class="{ on: isDispatcherOpen }" title="Open or close the dispatcher" @click="emit('dispatcher')"><kbd>Ctrl+Shift+D</kbd>dispatcher<span v-if="dispatcherCount.total" class="badge" :class="{ hot: dispatcherCount.isWaiting }">{{ dispatcherCount.total }}</span></button>
    <template v-if="isPanelPage">
      <span class="hint"><kbd>Ctrl+F</kbd>find session</span>
      <span class="hint"><kbd>Ctrl+Shift+E</kbd>focus panel</span>
      <span class="hint"><kbd>Ctrl+Shift+F</kbd>full screen</span>
    </template>
    <span class="hint"><kbd>Ctrl+K</kbd>prompts</span>
    <span class="hint"><kbd>Ctrl+Shift+Space</kbd>show/hide</span>
    <span class="hint"><kbd>Esc</kbd>close dialogs</span>
  </footer>
</template>

<style scoped>
.bar {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 15;
  display: flex;
  align-items: center;
  gap: 14px;
  height: 22px;
  padding: 0 10px;
  overflow: hidden;
  border-top: 1px solid var(--line);
  background: var(--bg-2);
  color: var(--text-4);
  font: 11px var(--font-ui);
  white-space: nowrap;
}
.item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font: inherit;
}
button.item {
  cursor: pointer;
}
button.item:hover,
button.item.on {
  color: var(--text-2);
}
.warn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--warn);
}
.warn i,
.err {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--warn);
}
.err {
  background: #f2706a;
}
.grow {
  flex: 1;
}
.badge {
  min-width: 14px;
  padding: 0 4px;
  border-radius: 7px;
  background: var(--bg-3);
  color: var(--text-2);
  font: 600 10px/14px var(--font-ui);
  text-align: center;
}
.badge.hot {
  background: var(--warn);
  color: var(--bg-1);
}
.pill {
  min-width: 52px;
  padding: 0 6px;
  border-radius: 7px;
  font: 600 10px/14px var(--font-mono);
  text-align: center;
}
.pill.low {
  background: var(--accent-soft);
  color: var(--ok);
}
.pill.mid {
  background: var(--warn-soft);
  color: var(--warn);
}
.pill.high {
  background: var(--danger-soft);
  color: var(--danger);
}
.hint {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
kbd {
  padding: 0 4px;
  border: 1px solid var(--line);
  border-radius: 3px;
  background: var(--bg-1);
  color: var(--text-3);
  font: 10px var(--font-mono);
}
</style>
