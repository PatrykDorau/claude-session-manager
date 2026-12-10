<script setup lang="ts">
import { ref } from 'vue'
import type { InboxItem, QuickAction } from '../../types'
import type { InboxRow, LiveOrder } from './inbox'
import { inboxOptions, inboxQuestion, lastReply, type InboxOption } from './inboxanswer'
import { ago } from '../../display'
import Icon from '../ui/Icon.vue'
import { useEscapeClose } from '../ui/escape'

defineProps<{ rows: InboxRow[]; order: LiveOrder }>()
const emit = defineEmits<{ open: [row: InboxRow]; close: []; order: [order: LiveOrder] }>()

const REASON: Record<string, string> = { waiting: 'needs you', checkout: 'turn finished', working: 'working', idle: 'idle' }
const isOpen = ref(true)
const close = (): void => emit('close')
useEscapeClose(isOpen, close)

const expandedId = ref<string | null>(null)
const item = ref<InboxItem | null>(null)
const messages = ref<{ role: 'user' | 'assistant'; text: string }[]>([])
const draft = ref('')
const error = ref('')
const isBusy = ref(false)
const isPlainAction = (a: QuickAction): boolean => !a.stages?.length && !a.prompt.includes('{')
const quickActions = window.api.getSettings().quickActions.filter(isPlainAction)

const toggle = async (row: InboxRow): Promise<void> => {
  if (expandedId.value === row.sessionId) {
    expandedId.value = null
    return
  }
  expandedId.value = row.sessionId
  item.value = null
  messages.value = []
  draft.value = ''
  error.value = ''
  const loaded = await window.api.getInboxItem(row.sessionId)
  if (expandedId.value !== row.sessionId) return
  item.value = loaded
  if (loaded) {
    messages.value = loaded.messages
    return
  }
  const detail = await window.api.getSessionDetail(row.sessionId)
  if (expandedId.value === row.sessionId) messages.value = detail?.messages ?? []
}
const settle = (sessionId: string, message: string | null): void => {
  if (expandedId.value !== sessionId) return
  error.value = message ?? ''
  if (!message) expandedId.value = null
}
const answer = async (row: InboxRow, key: string): Promise<void> => {
  const sessionId = row.sessionId
  const toolUseId = item.value?.pendingTool?.toolUseId
  if (!toolUseId || isBusy.value) return
  isBusy.value = true
  try {
    settle(sessionId, (await window.api.answerInbox(sessionId, toolUseId, key)).error)
  } catch (e) {
    settle(sessionId, e instanceof Error ? e.message : String(e))
  } finally {
    isBusy.value = false
  }
}
const send = async (row: InboxRow, text: string): Promise<void> => {
  const sessionId = row.sessionId
  const prompt = text.trim()
  if (!prompt || isBusy.value || inboxOptions(item.value).length) return
  isBusy.value = true
  try {
    settle(sessionId, (await window.api.sendPrompt(sessionId, prompt)).error)
  } catch (e) {
    settle(sessionId, e instanceof Error ? e.message : String(e))
  } finally {
    isBusy.value = false
  }
}
const answerByDigit = (row: InboxRow, e: KeyboardEvent): void => {
  if (expandedId.value !== row.sessionId) return
  const isOption = (o: InboxOption): boolean => o.key === e.key
  if (inboxOptions(item.value).some(isOption)) void answer(row, e.key)
}
</script>

<template>
  <div class="backdrop" @click="close" />
  <section class="popup" role="dialog" aria-label="Inbox">
    <header class="head">
      <Icon name="bell" :size="14" />
      <span>Inbox</span>
      <span class="count">{{ rows.length }}</span>
      <span class="grow" />
      <div class="modes">
        <button :class="{ on: order === 'attention' }" @click="emit('order', 'attention')">Needs me</button>
        <button :class="{ on: order === 'newest' }" @click="emit('order', 'newest')">Newest</button>
      </div>
    </header>
    <div v-if="!rows.length" class="note"><Icon name="check" :size="14" />No live sessions</div>
    <div class="rows">
      <article
        v-for="r in rows"
        :key="r.sessionId"
        class="tile"
        :class="r.status"
        tabindex="0"
        :title="r.title"
        @click="emit('open', r)"
        @keydown.enter.self="emit('open', r)"
        @keydown.right.self.prevent="toggle(r)"
        @keydown.space.self.prevent="toggle(r)"
        @keydown.self="answerByDigit(r, $event)"
      >
        <div class="top">
          <span class="key">{{ r.label }}</span>
          <span class="reason"><i />{{ REASON[r.status] ?? r.status }}</span>
          <span class="grow" />
          <span class="meta">{{ ago(r.since) }}</span>
          <button
            class="chev"
            :class="{ on: expandedId === r.sessionId }"
            title="Show the reply and answer here"
            @click.stop="toggle(r)"
          >
            ▾
          </button>
        </div>
        <p class="summary">{{ r.title || 'No title' }}</p>
        <div v-if="expandedId === r.sessionId" class="expanded" @click.stop @keydown.stop>
          <pre v-if="lastReply(messages)" class="reply">{{ lastReply(messages) }}</pre>
          <template v-if="item?.isWritable">
            <p v-if="inboxQuestion(item)" class="question">{{ inboxQuestion(item) }}</p>
            <div v-if="inboxOptions(item).length" class="options">
              <button
                v-for="o in inboxOptions(item)"
                :key="o.key"
                class="opt"
                :title="o.label"
                :disabled="isBusy"
                @click="answer(r, o.key)"
              >
                <b>{{ o.key }}</b
                >{{ o.label }}
              </button>
            </div>
            <textarea
              v-if="!inboxOptions(item).length"
              v-model="draft"
              class="prompt"
              rows="2"
              placeholder="Next instruction… (Ctrl+Enter)"
              @keydown.ctrl.enter.prevent="send(r, draft)"
            />
            <div v-if="quickActions.length && !inboxOptions(item).length" class="chips">
              <button
                v-for="a in quickActions"
                :key="a.label"
                class="opt"
                :title="a.prompt"
                :disabled="isBusy"
                @click="send(r, a.prompt)"
              >
                {{ a.label }}
              </button>
            </div>
          </template>
          <button v-else class="link" @click="emit('open', r)">Open session</button>
          <p v-if="error" class="error">{{ error }}</p>
        </div>
      </article>
    </div>
  </section>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
}
.popup {
  position: fixed;
  top: 52px;
  left: 56px;
  z-index: 41;
  display: flex;
  flex-direction: column;
  width: 360px;
  max-height: min(520px, calc(100vh - 80px));
  background: var(--bg-1);
  border: 1px solid var(--line-2);
  border-radius: 8px;
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
}
.head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px 8px;
  font: 600 13px var(--font-ui);
  color: var(--text);
  border-bottom: 1px solid var(--line);
}
.count {
  color: var(--text-3);
  font-weight: 400;
}
.rows {
  overflow-y: auto;
  padding: 8px;
}
.note {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 14px 12px;
  color: var(--text-4);
  font-size: 12px;
}
.tile {
  --edge: var(--accent);
  margin-bottom: 6px;
  padding: 8px 10px;
  border: 1px solid var(--line);
  border-left: 3px solid var(--edge);
  border-radius: 6px;
  background: var(--bg-2);
  cursor: pointer;
}
.tile:last-child {
  margin-bottom: 0;
}
.tile.waiting {
  --edge: var(--warn);
}
.tile.checkout {
  --edge: var(--accent);
}
.tile.working {
  --edge: #6aa9ff;
}
.tile.idle {
  --edge: var(--text-4);
}
.modes {
  display: flex;
  gap: 2px;
  padding: 2px;
  background: var(--bg-3);
  border-radius: 6px;
}
.modes button {
  height: 22px;
  padding: 0 8px;
  font: 400 11.5px var(--font-ui);
  color: var(--text-3);
  background: none;
  border: none;
  border-radius: 5px;
  cursor: pointer;
}
.modes button.on {
  color: var(--text);
  background: var(--bg-4);
}
.tile:hover,
.tile:focus-visible {
  background: var(--bg-4);
  outline: none;
}
.top {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}
.key {
  font: 600 12px var(--font-mono);
  color: var(--text-2);
}
.reason {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--edge);
}
.reason i {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--edge);
}
.grow {
  flex: 1;
}
.meta {
  color: var(--text-4);
}
.chev {
  padding: 0 4px;
  border: none;
  background: none;
  color: var(--text-4);
  font-size: 12px;
  cursor: pointer;
}
.chev.on {
  color: var(--accent);
  transform: rotate(180deg);
}
.expanded {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 6px;
  cursor: default;
}
.reply {
  margin: 0;
  max-height: 160px;
  overflow-y: auto;
  white-space: pre-wrap;
  font: 12px var(--font-ui);
  color: var(--text-2);
}
.question {
  margin: 0;
  font-size: 12px;
  color: var(--text);
}
.options,
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.opt {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 2px 8px;
  border: 1px solid var(--line-2);
  border-radius: 5px;
  background: var(--bg-1);
  color: var(--text);
  font: 12px var(--font-ui);
  cursor: pointer;
}
.opt b {
  margin-right: 5px;
  color: var(--text-4);
  font-family: var(--font-mono);
}
.opt:hover {
  border-color: var(--accent);
}
.prompt {
  resize: vertical;
  padding: 4px 6px;
  border: 1px solid var(--line-2);
  border-radius: 5px;
  background: var(--bg-1);
  color: var(--text);
  font: 12px var(--font-ui);
}
.link {
  align-self: flex-start;
  padding: 0;
  border: none;
  background: none;
  color: var(--text-3);
  font: 12px var(--font-ui);
  cursor: pointer;
}
.link:hover {
  color: var(--accent);
}
.error {
  margin: 0;
  font-size: 11px;
  color: var(--warn);
}
.summary {
  margin: 4px 0 0;
  overflow: hidden;
  color: var(--text-3);
  font-size: 12px;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
