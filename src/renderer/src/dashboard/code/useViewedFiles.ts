import { ref, computed, watch } from 'vue'
import type { ChangedFile } from '../../types'
import { changeSignature, isFileViewed, toggleViewed } from './viewed'

/** Per-branch "viewed" marks on changed files, kept in localStorage and reset when a file changes again. */
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export const useViewedFiles = (branchOf: () => string | null, changesOf: () => ChangedFile[]) => {
  const viewedKey = computed(() => {
    const name = branchOf()
    return name !== null ? `dash.viewed.${name}` : null
  })
  const viewed = ref<Record<string, string>>({})
  const loadViewed = (key: string | null): void => {
    try {
      viewed.value = key ? (JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, string>) : {}
    } catch {
      viewed.value = {}
    }
  }
  watch(viewedKey, loadViewed, { immediate: true })
  const signatureOf = (file: ChangedFile): string => changeSignature(file)
  const isViewed = (file: ChangedFile): boolean => isFileViewed(viewed.value, file.path, signatureOf(file))
  const viewedCount = computed(() => changesOf().filter(isViewed).length)
  const flipViewed = (file: ChangedFile): void => {
    viewed.value = toggleViewed(viewed.value, file.path, signatureOf(file))
    try {
      if (viewedKey.value) localStorage.setItem(viewedKey.value, JSON.stringify(viewed.value))
    } catch {
      return
    }
  }

  return { viewedKey, viewed, signatureOf, isViewed, viewedCount, flipViewed }
}
