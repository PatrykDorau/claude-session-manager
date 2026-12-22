<script setup lang="ts">
import type { Session } from '../../types'
import { formatWait, type Identity } from './commandpanel'
import type { NeedsMeEntry } from './needsme'
import Icon from '../ui/Icon.vue'
import IdentityMark from '../ui/IdentityMark.vue'

const props = defineProps<{
  entries: NeedsMeEntry[]
  labelOf: (s: Session) => string
  titleOf: (s: Session) => string
  identityOf: (s: Session) => Identity
  now: number
}>()
const emit = defineEmits<{ pick: [id: string] }>()

const timeOf = (e: NeedsMeEntry): string =>
  e.kind === 'waiting'
    ? formatWait(props.now - e.since)
    : `done ${formatWait(props.now - e.since)} ago`
const hintOf = (e: NeedsMeEntry): string =>
  `${e.kind === 'waiting' ? 'Waits for you' : 'Finished turn, not checked yet'} — ${props.labelOf(e.session)}: ${props.titleOf(e.session)}`
const pick = (e: NeedsMeEntry): void => emit('pick', e.session.id)
</script>

<template>
  <div v-if="entries.length" class="needs-me" role="list" aria-label="Sessions that need you">
    <button
      v-for="e in entries"
      :key="e.session.id"
      class="chip"
      :class="e.kind"
      role="listitem"
      :title="hintOf(e)"
      @click="pick(e)"
    >
      <Icon :name="e.kind === 'waiting' ? 'alert' : 'flag'" :size="12" />
      <IdentityMark :identity="identityOf(e.session)" :size="16" />
      <span class="label">{{ labelOf(e.session) }}</span>
      <span v-if="titleOf(e.session) !== labelOf(e.session)" class="title">{{
        titleOf(e.session)
      }}</span>
      <span class="time">{{ timeOf(e) }}</span>
    </button>
  </div>
</template>

<style scoped>
.needs-me {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--line-2);
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  max-width: 100%;
  padding: 2px 8px;
  font-size: 12px;
  color: var(--text);
  background: var(--bg-2);
  border: 1px solid var(--line-2);
  border-radius: 9px;
  cursor: pointer;
}
.chip.waiting {
  border: 1px solid var(--warn);
}
.chip.waiting > :first-child {
  color: var(--warn);
}
.chip.turn {
  border: 1px dashed var(--ok);
}
.chip.turn > :first-child {
  color: var(--ok);
}
.label {
  flex: none;
  font-weight: 600;
}
.title {
  min-width: 0;
  max-width: 22ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-2);
}
.time {
  flex: none;
  opacity: 0.8;
}
</style>
