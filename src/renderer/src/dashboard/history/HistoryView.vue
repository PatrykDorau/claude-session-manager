<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type {
  CommitHit,
  Freshness,
  HistorySince,
  LineContainment,
  RepoInfo,
  SearchResult,
  TicketRepoSummary
} from '../../types'
import { SEARCH_DEBOUNCE_MS, fetchedLabel, isFetchChanged, summaryLabel } from './history'
import CommitList from './CommitList.vue'
import CommitDetail from './CommitDetail.vue'
import Splitter from '../ui/Splitter.vue'
import Icon from '../ui/Icon.vue'
import { clampSize, readSize, writeSize } from '../dashboard'

const props = defineProps<{ commit: { repo: string; sha: string } | null }>()
const emit = defineEmits<{
  'update:commit': [value: { repo: string; sha: string } | null]
  openTicket: [key: string]
}>()

const SINCE_OPTIONS: HistorySince[] = ['7d', '30d', '90d', '1y', 'all']
const CLOCK_MS = 30 * 1000

const text = ref('')
const repoPath = ref('')
const author = ref('')
const since = ref<HistorySince>('30d')
const repos = ref<RepoInfo[]>([])
const authors = ref<{ name: string; email: string }[]>([])
const freshness = ref<Freshness[]>([])
const isFetchRunning = ref(false)
const fetchTick = ref(0)
const now = ref(Date.now())
const result = ref<SearchResult | null>(null)
const summaries = ref<TicketRepoSummary[]>([])
const isSearching = ref(false)
const searchError = ref<string | null>(null)
const chips = ref<Record<string, LineContainment[]>>({})
const pendingChips = new Set<string>()
const panes = ref<HTMLDivElement | null>(null)
const listWidth = ref(readSize('dash.historyListWidth', 420))
let searchSeq = 0
let searchTimer: ReturnType<typeof setTimeout> | null = null
let clockTimer: ReturnType<typeof setInterval> | null = null
let isFirstActivation = true

const keyOf = (hit: { repo: string; sha: string }): string => `${hit.repo}@${hit.sha}`
const toOpenKey = (): string | null => (props.commit ? keyOf(props.commit) : null)
const openKey = computed(toOpenKey)
const toHits = (): CommitHit[] => result.value?.hits ?? []
const hits = computed(toHits)
const isOpenHit = (hit: CommitHit): boolean => keyOf(hit) === openKey.value
const toOpenHit = (): CommitHit | null => hits.value.find(isOpenHit) ?? null
const openHit = computed(toOpenHit)
const toFreshnessText = (): string =>
  isFetchRunning.value ? 'fetching…' : fetchedLabel(freshness.value, now.value)
const freshnessText = computed(toFreshnessText)
const repoNameOf = (path: string): string => {
  const isRepo = (repo: RepoInfo): boolean => repo.path === path
  return repos.value.find(isRepo)?.name ?? path
}
const toFreshnessTitle = (): string => {
  const isFailed = (item: Freshness): boolean => !!item.error
  const toLine = (item: Freshness): string => `${repoNameOf(item.repo)}: ${item.error}`
  return freshness.value.filter(isFailed).map(toLine).join('\n')
}
const freshnessTitle = computed(toFreshnessTitle)
const toIsFetchFailed = (): boolean => freshnessTitle.value !== ''
const isFetchFailed = computed(toIsFetchFailed)

const runSearch = async (): Promise<void> => {
  searchSeq += 1
  const seq = searchSeq
  const query = {
    text: text.value,
    repo: repoPath.value || null,
    author: author.value || null,
    since: since.value
  }
  isSearching.value = true
  searchError.value = null
  try {
    const found = await window.api.searchHistory(query)
    if (seq !== searchSeq) return
    result.value = found
    summaries.value = []
    isSearching.value = false
    if (found.kind !== 'ticket') return
    const ticketSummaries = await window.api.historyTicketSummary(found.hits, query.text.trim())
    if (seq === searchSeq) summaries.value = ticketSummaries
  } catch (e) {
    if (seq !== searchSeq) return
    searchError.value = e instanceof Error ? e.message : String(e)
    isSearching.value = false
  }
}
const scheduleSearch = (): void => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(runSearch, SEARCH_DEBOUNCE_MS)
}
watch([text, repoPath, author, since], scheduleSearch)

const loadAuthors = async (): Promise<void> => {
  authors.value = await window.api.historyAuthors(since.value)
}
watch(since, loadAuthors)

const loadChips = async (hit: CommitHit): Promise<void> => {
  const key = keyOf(hit)
  if (chips.value[key] || pendingChips.has(key)) return
  pendingChips.add(key)
  try {
    const lines = await window.api.historyContainment(hit.repo, hit.sha, false)
    chips.value = { ...chips.value, [key]: lines }
  } finally {
    pendingChips.delete(key)
  }
}

const runFetch = async (isForced: boolean): Promise<void> => {
  const before = freshness.value
  isFetchRunning.value = true
  try {
    freshness.value = await window.api.historyFetch(isForced)
  } finally {
    isFetchRunning.value = false
    now.value = Date.now()
  }
  if (!isFetchChanged(before, freshness.value)) return
  chips.value = {}
  fetchTick.value += 1
  await runSearch()
}
const fetchNow = (): void => {
  void runFetch(true)
}
const refreshPage = async (): Promise<void> => {
  repos.value = await window.api.historyRepos()
  freshness.value = await window.api.historyFreshness()
  now.value = Date.now()
  void runFetch(false)
}

const openCommit = (hit: CommitHit): void => {
  emit('update:commit', { repo: hit.repo, sha: hit.sha })
}
const openTicket = (key: string): void => {
  emit('openTicket', key)
}

const resizeList = (delta: number): void => {
  const total = panes.value?.clientWidth ?? 1400
  listWidth.value = clampSize(listWidth.value + delta, 280, total - 400)
}
const saveListWidth = (): void => writeSize('dash.historyListWidth', listWidth.value)

const tickClock = (): void => {
  now.value = Date.now()
}
const startPage = (): void => {
  clockTimer = setInterval(tickClock, CLOCK_MS)
  void refreshPage()
  void loadAuthors()
  void runSearch()
}
const reactivatePage = (): void => {
  if (isFirstActivation) {
    isFirstActivation = false
    return
  }
  void refreshPage()
}
const stopPage = (): void => {
  if (searchTimer) clearTimeout(searchTimer)
  if (clockTimer) clearInterval(clockTimer)
}
onMounted(startPage)
onActivated(reactivatePage)
onBeforeUnmount(stopPage)
</script>

<template>
  <div class="view">
    <nav class="tabs">
      <button class="on"><Icon name="branch" :size="15" />Commits</button>
      <button disabled title="Coming later">Branches<span class="count">soon</span></button>
      <button disabled title="Coming later">Files<span class="count">soon</span></button>
      <span class="grow" />
      <span class="fresh" :class="{ bad: isFetchFailed }" :title="freshnessTitle">
        <span v-if="isFetchRunning" class="spin" />{{ freshnessText }}
      </span>
      <button
        class="refresh"
        title="Fetch all repos now"
        :disabled="isFetchRunning"
        @click="fetchNow"
      >
        <Icon name="refresh" :size="14" />
      </button>
    </nav>
    <div ref="panes" class="panes">
      <section class="pane list" :style="{ flex: 'none', width: `${listWidth}px` }">
        <div class="controls">
          <label class="search">
            <Icon name="search" :size="14" />
            <input v-model="text" placeholder="Ticket, hash or text" spellcheck="false" />
            <span v-if="isSearching" class="spin" />
          </label>
          <div class="filters">
            <select v-model="repoPath" aria-label="Repo">
              <option value="">Repo: all</option>
              <option v-for="repo in repos" :key="repo.path" :value="repo.path">
                {{ repo.name }}
              </option>
            </select>
            <select v-model="author" aria-label="Author">
              <option value="">Author: any</option>
              <option v-for="a in authors" :key="a.email" :value="a.email">
                {{ a.name }} &lt;{{ a.email }}&gt;
              </option>
            </select>
            <select v-model="since" aria-label="Since">
              <option v-for="option in SINCE_OPTIONS" :key="option" :value="option">
                Since: {{ option }}
              </option>
            </select>
          </div>
          <ul v-if="summaries.length" class="summaries">
            <li v-for="summary in summaries" :key="summary.repo">{{ summaryLabel(summary) }}</li>
          </ul>
          <p v-if="searchError" class="warn">{{ searchError }}</p>
          <p v-if="result?.isTruncated" class="note">showing 200 — narrow the search</p>
          <p v-if="result && hits.length === 0 && !isSearching" class="note">No commits found.</p>
        </div>
        <CommitList
          :hits="hits"
          :open-key="openKey"
          :chips="chips"
          @open="openCommit"
          @visible="loadChips"
        />
      </section>
      <Splitter @resize="resizeList" @done="saveListWidth" />
      <section class="pane">
        <CommitDetail
          v-if="commit"
          :commit="commit"
          :hit="openHit"
          :fetch-tick="fetchTick"
          @open-ticket="openTicket"
        />
        <div v-else class="empty">
          <Icon name="branch" :size="34" />
          <p>Pick a commit to see its changes.</p>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.view {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-1);
}
.tabs {
  flex: none;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
}
.tabs button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 38px;
  padding: 0 10px;
  font: 500 13px var(--font-ui);
  color: var(--text-4);
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  cursor: pointer;
}
.tabs button:disabled {
  opacity: 0.6;
  cursor: default;
}
.tabs button.on {
  color: var(--text);
  border-bottom-color: var(--accent);
}
.tabs .refresh {
  height: 28px;
  padding: 0 6px;
  border-bottom: none;
  border-radius: 6px;
}
.tabs .refresh:hover:not(:disabled) {
  color: var(--text);
  background: var(--bg-4);
}
.count {
  padding: 0 6px;
  font-size: 11px;
  line-height: 16px;
  color: var(--text-3);
  background: var(--bg-4);
  border-radius: 8px;
}
.grow {
  flex: 1;
}
.fresh {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-4);
}
.fresh.bad {
  color: var(--warn);
}
.panes {
  flex: 1;
  min-height: 0;
  display: flex;
}
.pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.pane.list {
  border-right: 1px solid var(--line);
}
.controls {
  flex: none;
  padding: 10px 8px 0;
}
.search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  margin: 0 4px;
  padding: 0 10px;
  color: var(--text-4);
  background: var(--bg-3);
  border: 1px solid var(--line-2);
  border-radius: 8px;
}
.search:focus-within {
  border-color: var(--accent);
}
.search input {
  flex: 1;
  min-width: 0;
  padding: 0;
  font: 13px var(--font-ui);
  color: var(--text);
  background: none;
  border: none;
  outline: none;
}
.search input::placeholder {
  color: var(--text-4);
}
.filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 6px 4px 0;
}
select {
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 6px;
  font: 12px var(--font-ui);
  color: var(--text-2);
  background: var(--bg-3);
  border: 1px solid var(--line-2);
  border-radius: 7px;
  outline: none;
}
select:focus {
  border-color: var(--accent);
}
.summaries {
  margin: 8px 4px 0;
  padding: 0;
  list-style: none;
  font: 12px/1.6 var(--font-mono);
  color: var(--text-2);
}
.note {
  margin: 8px 4px 0;
  padding: 8px 10px;
  font-size: 12px;
  color: var(--text-3);
  background: var(--bg-2);
  border: 1px solid var(--line);
  border-radius: 8px;
}
.warn {
  margin: 8px 4px 0;
  font-size: 12px;
  color: var(--warn);
}
.empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
  color: var(--text-3);
}
.spin {
  flex: none;
  width: 12px;
  height: 12px;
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
