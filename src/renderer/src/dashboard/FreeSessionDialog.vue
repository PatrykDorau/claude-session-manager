<script setup lang="ts">
import { computed, ref } from 'vue'

const emit = defineEmits<{ close: []; started: [sessionId: string] }>()

const repos = window.api.getTaskRepos()
const toKey = (p: string): string => p.toLowerCase().replace(/\\/g, '/').replace(/\/+$/, '')
const isUnlisted = (p: string): boolean => !repos.roots.some((r) => toKey(r.path) === toKey(p))
const toRoot = (p: string): { path: string; name: string } => ({
  path: p,
  name: p.split(/[\\/]/).filter(Boolean).pop() ?? p
})
const roots = ref([
  ...repos.roots,
  ...[...new Set(Object.values(repos.byPrefix))].filter(isUnlisted).map(toRoot)
])
const folder = ref(roots.value[0]?.path ?? '')
const name = ref('')
const prompt = ref('')
const isStarting = ref(false)
const error = ref<string | null>(null)
const isReady = computed(() => !!folder.value && !!prompt.value.trim() && !isStarting.value)

const pickFolder = async (): Promise<void> => {
  const result = await window.api.pickRepo()
  error.value = result.error
  const picked = result.repo
  if (!picked) return
  if (!roots.value.some((r) => toKey(r.path) === toKey(picked.path)))
    roots.value = [...roots.value, picked]
  folder.value = picked.path
}

const start = async (): Promise<void> => {
  if (!isReady.value) return
  isStarting.value = true
  error.value = null
  try {
    const result = await window.api.startFreeSession(folder.value, prompt.value.trim(), name.value)
    error.value = result.error
    if (!result.error && result.sessionId) emit('started', result.sessionId)
  } catch (e) {
    error.value = String(e)
  } finally {
    isStarting.value = false
  }
}
const onPromptKey = (e: KeyboardEvent): void => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void start()
}
</script>

<template>
  <div class="modal" @click.self="emit('close')">
    <div class="dialog">
      <header>
        <h2>New session</h2>
        <button class="x" title="Close" @click="emit('close')">✕</button>
      </header>
      <p class="hint">
        A background Claude session that is not tied to a ticket. It shows up in Live and is pinned
        here.
      </p>
      <label class="field">
        <span>Folder</span>
        <select v-model="folder" :disabled="isStarting">
          <option v-for="r in roots" :key="r.path" :value="r.path">
            {{ r.name }} · {{ r.path }}
          </option>
        </select>
        <button
          class="btn ghost"
          :disabled="isStarting"
          title="Choose a folder that is not on the list"
          @click="pickFolder"
        >
          Other…
        </button>
      </label>
      <label class="field">
        <span>Name</span>
        <input v-model="name" :disabled="isStarting" placeholder="optional" />
      </label>
      <textarea
        v-model="prompt"
        rows="6"
        :disabled="isStarting"
        placeholder="First prompt (Ctrl+Enter starts)"
        @keydown="onPromptKey"
      />
      <div v-if="error" class="warn">{{ error }}</div>
      <div class="btns">
        <span v-if="isStarting" class="muted"
          ><span class="spin" />Starting Claude in the background…</span
        >
        <button class="btn ghost" :disabled="isStarting" @click="emit('close')">Cancel</button>
        <button class="btn primary" :disabled="!isReady" @click="start">Start</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.modal {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.6);
}
.dialog {
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-sizing: border-box;
  width: min(620px, 100%);
  padding: 16px 18px;
  background: var(--bg-3);
  border: 1px solid var(--line-2);
  border-radius: 12px;
}
header {
  display: flex;
  align-items: center;
}
h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--text);
}
.x {
  margin-left: auto;
  color: var(--text-3);
  background: none;
  border: none;
  cursor: pointer;
}
.hint {
  margin: 0;
  font-size: 12px;
  color: var(--text-4);
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--text-3);
}
.field > span {
  width: 48px;
}
.field select,
.field input,
textarea {
  flex: 1;
  min-width: 0;
  padding: 5px 8px;
  font: 12.5px var(--font-ui);
  color: var(--text);
  background: var(--bg-2);
  border: 1px solid var(--line-2);
  border-radius: 6px;
  outline: none;
}
textarea {
  resize: vertical;
}
.field select:focus,
.field input:focus,
textarea:focus {
  border-color: var(--accent);
}
.warn {
  font-size: 12px;
  color: var(--warn, #d29922);
  overflow-wrap: anywhere;
}
.btns {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
.muted {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-right: auto;
  font-size: 12px;
  color: var(--text-4);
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
.btn {
  height: 28px;
  padding: 0 12px;
  font: 600 12px var(--font-ui);
  border-radius: 6px;
  cursor: pointer;
}
.btn:disabled {
  opacity: 0.5;
  cursor: default;
}
.btn.primary {
  color: var(--on-accent);
  background: var(--accent);
  border: 1px solid var(--accent);
}
.btn.ghost {
  font-weight: 400;
  color: var(--text-3);
  background: none;
  border: 1px solid var(--line-2);
}
</style>
