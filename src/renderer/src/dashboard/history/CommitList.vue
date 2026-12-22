<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CommitHit, LineContainment } from '../../types'
import { lineChip, shortDate } from './history'

const props = defineProps<{
  hits: CommitHit[]
  openKey: string | null
  chips: Record<string, LineContainment[]>
}>()
const emit = defineEmits<{ open: [hit: CommitHit]; visible: [hit: CommitHit] }>()

const list = ref<HTMLElement | null>(null)
const cursor = ref(0)
let observer: IntersectionObserver | null = null

const keyOf = (hit: CommitHit): string => `${hit.repo}@${hit.sha}`
const fullDate = (ms: number): string => new Date(ms).toLocaleString()

const scrollToCursor = (): void => {
  const row = list.value?.querySelectorAll<HTMLElement>('[data-key]')[cursor.value]
  row?.scrollIntoView({ block: 'nearest' })
}
const moveCursor = (step: number): void => {
  if (props.hits.length === 0) return
  cursor.value = Math.min(props.hits.length - 1, Math.max(0, cursor.value + step))
  void nextTick(scrollToCursor)
}
const openAt = (at: number): void => {
  const hit = props.hits[at]
  if (!hit) return
  cursor.value = at
  emit('open', hit)
}
const onKey = (e: KeyboardEvent): void => {
  if (e.key === 'ArrowDown') moveCursor(1)
  else if (e.key === 'ArrowUp') moveCursor(-1)
  else if (e.key === 'Enter') openAt(cursor.value)
  else return
  e.preventDefault()
}
const onRowClick = (at: number): void => {
  openAt(at)
  list.value?.focus()
}

const onIntersect = (entries: IntersectionObserverEntry[]): void => {
  const showHit = (entry: IntersectionObserverEntry): void => {
    if (!entry.isIntersecting) return
    const key = (entry.target as HTMLElement).dataset.key
    const isKey = (hit: CommitHit): boolean => keyOf(hit) === key
    const hit = props.hits.find(isKey)
    if (hit) emit('visible', hit)
  }
  entries.forEach(showHit)
}
const observeRows = (): void => {
  if (!observer || !list.value) return
  observer.disconnect()
  const observeRow = (row: HTMLElement): void => observer?.observe(row)
  list.value.querySelectorAll<HTMLElement>('[data-key]').forEach(observeRow)
}
const resetCursor = (): void => {
  const isOpen = (hit: CommitHit): boolean => keyOf(hit) === props.openKey
  cursor.value = Math.max(0, props.hits.findIndex(isOpen))
  observeRows()
}
watch(() => props.hits, resetCursor, { flush: 'post' })

const startObserver = (): void => {
  observer = new IntersectionObserver(onIntersect, { root: list.value })
  resetCursor()
}
const stopObserver = (): void => observer?.disconnect()
onMounted(startObserver)
onBeforeUnmount(stopObserver)
</script>

<template>
  <div ref="list" class="rows" tabindex="0" @keydown="onKey">
    <div
      v-for="(hit, at) in hits"
      :key="keyOf(hit)"
      :data-key="keyOf(hit)"
      class="row"
      :class="{ sel: keyOf(hit) === openKey, cur: at === cursor }"
      @click="onRowClick(at)"
    >
      <div class="top">
        <span class="repo">{{ hit.repoName }}</span>
        <span class="sha">{{ hit.sha.slice(0, 7) }}</span>
        <span class="date" :title="fullDate(hit.committedAt)">{{
          shortDate(hit.committedAt)
        }}</span>
      </div>
      <p class="subject" :title="hit.subject">{{ hit.subject }}</p>
      <div class="meta">
        <span class="who">{{ hit.author }}</span>
        <span
          v-for="line in chips[keyOf(hit)] ?? []"
          :key="line.ref"
          class="chip"
          :class="lineChip(line).state"
          :title="lineChip(line).title"
          >{{ lineChip(line).text }}</span
        >
      </div>
    </div>
  </div>
</template>

<style scoped>
.rows {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 6px 8px 16px;
  outline: none;
}
.row {
  margin: 0 2px 6px;
  padding: 8px 10px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  border-radius: 9px;
  cursor: pointer;
}
.row:hover {
  border-color: var(--line-3);
}
.rows:focus-visible .row.cur {
  border-color: var(--text-4);
}
.row.sel {
  background: var(--bg-3);
  border-color: var(--accent);
  box-shadow: inset 3px 0 0 var(--accent);
}
.top,
.meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 11.5px;
  color: var(--text-4);
}
.meta {
  flex-wrap: wrap;
  gap: 4px 8px;
  margin-top: 4px;
}
.repo {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
  color: var(--text-3);
}
.sha {
  flex: none;
  font: 600 11.5px var(--font-mono);
  color: var(--text-3);
}
.date {
  flex: none;
  margin-left: auto;
}
.subject {
  margin: 4px 0 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font: 500 13px/1.4 var(--font-ui);
  color: var(--text);
}
.who {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-3);
}
.chip {
  flex: none;
  padding: 0 6px;
  font: 11px/16px var(--font-mono);
  border-radius: 8px;
}
.chip.yes,
.chip.copy {
  color: var(--ok);
  background: var(--accent-soft);
}
.chip.no {
  color: var(--text-4);
  background: var(--bg-4);
}
</style>
