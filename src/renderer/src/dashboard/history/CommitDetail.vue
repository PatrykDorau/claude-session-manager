<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { CommitHit, LineContainment } from '../../types'
import { lineChip, ticketKeyOf } from './history'
import CodeView from '../code/CodeView.vue'
import Icon from '../ui/Icon.vue'

const props = defineProps<{
  commit: { repo: string; sha: string }
  hit: CommitHit | null
  fetchTick: number
}>()
const emit = defineEmits<{ openTicket: [key: string] }>()

const BODY_LINES = 6

const meta = ref<CommitHit | null>(null)
const body = ref('')
const lines = ref<LineContainment[] | null>(null)
const isBodyOpen = ref(false)
const isCopied = ref(false)
let loadSeq = 0

const isSameCommit = (hit: CommitHit | null): boolean =>
  !!hit && hit.repo === props.commit.repo && hit.sha === props.commit.sha

const findMeta = async (): Promise<CommitHit | null> => {
  if (isSameCommit(props.hit)) return props.hit
  const result = await window.api.searchHistory({
    text: props.commit.sha,
    repo: props.commit.repo,
    author: null,
    since: 'all'
  })
  const isCommit = (hit: CommitHit): boolean => hit.sha === props.commit.sha
  return result.hits.find(isCommit) ?? null
}

const load = async (): Promise<void> => {
  loadSeq += 1
  const seq = loadSeq
  const { repo, sha } = props.commit
  meta.value = isSameCommit(props.hit) ? props.hit : null
  body.value = ''
  lines.value = null
  isBodyOpen.value = false
  isCopied.value = false
  try {
    const [found, text, deep] = await Promise.all([
      findMeta(),
      window.api.historyCommitBody(repo, sha),
      window.api.historyContainment(repo, sha, true)
    ])
    if (seq !== loadSeq) return
    meta.value = found
    body.value = text
    lines.value = deep
  } catch {
    if (seq === loadSeq) lines.value = []
  }
}
const refreshLines = async (): Promise<void> => {
  const seq = loadSeq
  const { repo, sha } = props.commit
  try {
    const deep = await window.api.historyContainment(repo, sha, true)
    if (seq === loadSeq) lines.value = deep
  } catch {
    return
  }
}
const commitKey = (): string => `${props.commit.repo}@${props.commit.sha}`
watch(commitKey, load, { immediate: true })
const toFetchTick = (): number => props.fetchTick
watch(toFetchTick, refreshLines)

const toRepoName = (): string => meta.value?.repoName ?? props.commit.repo
const repoName = computed(toRepoName)
const toTicketKey = (): string | null => (meta.value ? ticketKeyOf(meta.value.subject) : null)
const ticketKey = computed(toTicketKey)
const toBodyLines = (): string[] => (body.value ? body.value.split('\n') : [])
const bodyLines = computed(toBodyLines)
const toIsBodyLong = (): boolean => bodyLines.value.length > BODY_LINES
const isBodyLong = computed(toIsBodyLong)
const toShownBody = (): string =>
  isBodyLong.value && !isBodyOpen.value
    ? bodyLines.value.slice(0, BODY_LINES).join('\n')
    : body.value
const shownBody = computed(toShownBody)
const toIsMerge = (): boolean => (meta.value?.parents.length ?? 0) > 1
const isMerge = computed(toIsMerge)
const toAuthoredText = (): string =>
  meta.value ? new Date(meta.value.authoredAt).toLocaleString() : ''
const authoredText = computed(toAuthoredText)
const toShort = (sha: string): string => sha.slice(0, 7)

const copySha = (): void => {
  window.api.copyText(props.commit.sha)
  isCopied.value = true
}
const toggleBody = (): void => {
  isBodyOpen.value = !isBodyOpen.value
}
const openTicket = (): void => {
  if (ticketKey.value) emit('openTicket', ticketKey.value)
}
</script>

<template>
  <div class="detail">
    <header class="head">
      <h2 class="subject">{{ meta?.subject ?? toShort(commit.sha) }}</h2>
      <pre v-if="shownBody" class="body">{{ shownBody }}</pre>
      <button v-if="isBodyLong" class="linkbtn" @click="toggleBody">
        {{ isBodyOpen ? 'Show less' : 'Show more' }}
      </button>
      <div class="facts">
        <span class="sha">{{ toShort(commit.sha) }}</span>
        <button class="icon" :title="isCopied ? 'Copied' : 'Copy the full hash'" @click="copySha">
          <Icon :name="isCopied ? 'check' : 'copy'" :size="13" />
        </button>
        <span v-if="meta" class="who" :title="meta.email">
          <Icon name="user" :size="13" />{{ meta.author }} &lt;{{ meta.email }}&gt;
        </span>
        <span v-if="meta">{{ authoredText }}</span>
      </div>
      <div class="facts">
        <span class="repo">{{ repoName }}</span>
        <button v-if="ticketKey" class="jira" title="Open the ticket" @click="openTicket">
          {{ ticketKey }} ↗
        </button>
        <span v-if="meta?.parents.length" class="parents">
          parents:
          <span v-for="parent in meta.parents" :key="parent" class="sha">{{
            toShort(parent)
          }}</span>
        </span>
        <span v-if="isMerge" class="merge">merge — diff against first parent</span>
      </div>
      <div class="facts">
        <span class="lbl">in:</span>
        <span v-if="lines === null" class="spin" />
        <span v-else-if="lines.length === 0" class="lbl">no main lines</span>
        <span
          v-for="line in lines ?? []"
          :key="line.ref"
          class="chip"
          :class="lineChip(line).state"
          :title="lineChip(line).title"
          >{{ lineChip(line).text }}</span
        >
      </div>
    </header>
    <CodeView
      :commit="commit"
      :cwd="commit.repo"
      ticket-key=""
      ticket-title=""
      :can-ask="false"
      :source-session-id="null"
    />
  </div>
</template>

<style scoped>
.detail {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.head {
  flex: none;
  max-height: 45%;
  overflow-y: auto;
  padding: 12px 16px 10px;
  border-bottom: 1px solid var(--line);
}
.subject {
  margin: 0;
  font: 600 14px/1.4 var(--font-ui);
  color: var(--text);
}
.body {
  margin: 8px 0 0;
  white-space: pre-wrap;
  word-break: break-word;
  font: 12px/1.5 var(--font-mono);
  color: var(--text-3);
}
.linkbtn {
  padding: 0;
  font: 600 12px var(--font-ui);
  color: var(--accent);
  background: none;
  border: none;
  cursor: pointer;
}
.facts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-4);
}
.sha {
  font: 600 12px var(--font-mono);
  color: var(--text-3);
}
.parents .sha {
  margin-left: 6px;
}
.icon {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  margin-left: -6px;
  padding: 0;
  color: var(--text-4);
  background: none;
  border: none;
  border-radius: 5px;
  cursor: pointer;
}
.icon:hover {
  color: var(--text);
  background: var(--bg-4);
}
.who {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-3);
}
.repo {
  font-weight: 600;
  color: var(--text-3);
}
.jira {
  padding: 0;
  font: 600 12px var(--font-mono);
  color: var(--info);
  background: none;
  border: none;
  cursor: pointer;
}
.jira:hover {
  text-decoration: underline;
}
.merge {
  color: var(--warn);
}
.lbl {
  color: var(--text-4);
}
.chip {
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
</style>
