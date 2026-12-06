import { ref, computed, watch } from 'vue'
import { isIdentifierQuery, groupHits } from './codenav'

/** Project-wide code search for the code view: debounced query, remembered scope, grouped identifier hits. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export const useCodeSearch = (cwdOf: () => string, filesOf: () => string[]) => {
  const searchQuery = ref('')
  const searchResults = ref<{ path: string; line: number; text: string }[]>([])
  const searchedFor = ref('')
  const isSearching = ref(false)
  let searchTimer: ReturnType<typeof setTimeout> | null = null
  const runSearch = async (): Promise<void> => {
    const query = searchQuery.value.trim()
    if (searchTimer) clearTimeout(searchTimer)
    if (query.length < 2) {
      searchResults.value = []
      searchedFor.value = ''
      return
    }
    isSearching.value = true
    const scope = searchScope.value
    const results = await window.api.searchCode(cwdOf(), query, scope, isIdentifierQuery(query))
    isSearching.value = false
    if (query !== searchQuery.value.trim() || scope !== searchScope.value) return
    searchResults.value = results
    searchedFor.value = query
    isImportsOpen.value = false
    isUsagesOpen.value = !grouped.value?.definitions.length
  }
  const startSearch = (): void => {
    void runSearch()
  }
  const scheduleSearch = (): void => {
    if (searchTimer) clearTimeout(searchTimer)
    searchTimer = setTimeout(startSearch, 400)
  }
  const readScope = (): string => {
    try {
      return localStorage.getItem('dash.searchScope') ?? ''
    } catch {
      return ''
    }
  }
  const searchScope = ref(readScope())
  const setScope = (scope: string): void => {
    searchScope.value = scope
  }
  const saveScope = (scope: string): void => {
    scheduleSearch()
    try {
      localStorage.setItem('dash.searchScope', scope)
    } catch {
      return
    }
  }
  watch(searchScope, saveScope)
  const isImportsOpen = ref(false)
  const isUsagesOpen = ref(false)
  const grouped = computed(() => (isIdentifierQuery(searchedFor.value) ? groupHits(searchResults.value, searchedFor.value, filesOf()) : null))

  return { searchQuery, searchResults, searchedFor, isSearching, runSearch, startSearch, scheduleSearch, searchScope, setScope, isImportsOpen, isUsagesOpen, grouped }
}
