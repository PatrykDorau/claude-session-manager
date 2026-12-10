<script setup lang="ts">
import type { SessionWorkRow } from './sessionwork'
import TaskTile from '../panel/TaskTile.vue'

defineProps<{ rows: SessionWorkRow[]; selectedKey: string | null }>()
const emit = defineEmits<{ 'select-ticket': [key: string]; 'select-mr': [key: string] }>()

const openRow = (r: SessionWorkRow): void => {
  if (r.kind === 'ticket') emit('select-ticket', r.key)
  else emit('select-mr', r.key)
}
const openMr = (key: string): void => emit('select-mr', key)
const tagOf = (r: SessionWorkRow): string => (r.kind === 'ticket' ? 'ticket' : r.isMine ? 'mine' : 'review')
const ticketKeyOf = (r: SessionWorkRow): string | null => (r.kind === 'ticket' ? r.key : r.mr.ticket)
</script>

<template>
  <div v-if="!rows.length" class="note">No tickets or merge requests with a running session</div>
  <TaskTile
    v-for="r in rows"
    :key="`${r.kind}:${r.key}`"
    :ticket-key="ticketKeyOf(r)"
    :summary="r.title"
    :priority="r.mr?.priority ?? null"
    :mr="r.mr"
    :session="r.session"
    :is-selected="selectedKey === r.key"
    :class="{ 'has-session': r.session.isLive, 'needs-input': r.session.isLive && r.session.status === 'waiting' }"
    tabindex="0"
    @click="openRow(r)"
    @keydown.enter="openRow(r)"
    @open-mr="openMr"
  >
    <template #top>
      <span class="kind">{{ tagOf(r) }}</span>
    </template>
  </TaskTile>
</template>

<style scoped>
.note {
  padding: 8px 10px;
  color: var(--text-3);
  font: 12px var(--font-ui);
}
.kind {
  padding: 0 6px;
  font: 11px var(--font-ui);
  color: var(--text-3);
  border: 1px solid var(--line);
  border-radius: 6px;
}
</style>
