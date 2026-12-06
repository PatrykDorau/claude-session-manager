<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

type Routine = Awaited<ReturnType<typeof window.api.listRoutines>>['routines'][number]

const emit = defineEmits<{ close: []; started: [sessionId: string] }>()

const MODELS = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5']

const routines = ref<Routine[]>([])
const isLoading = ref(false)
const busyId = ref<string | null>(null)
const error = ref<string | null>(null)
const isAdding = ref(false)
const name = ref('')
const cron = ref('0 7 * * 1-5')
const model = ref(MODELS[0])
const prompt = ref('')
const isCreating = ref(false)

const environmentId = computed(
  () => routines.value.find((r) => r.environmentId)?.environmentId ?? null
)
const isReady = computed(
  () =>
    !!name.value.trim() &&
    !!cron.value.trim() &&
    !!prompt.value.trim() &&
    !!environmentId.value &&
    !isCreating.value
)

const load = async (): Promise<void> => {
  isLoading.value = true
  error.value = null
  try {
    const result = await window.api.listRoutines()
    error.value = result.error
    if (!result.error) routines.value = result.routines
  } finally {
    isLoading.value = false
  }
}
onMounted(load)

const toggle = async (routine: Routine): Promise<void> => {
  busyId.value = routine.id
  error.value = null
  try {
    const result = await window.api.setRoutineEnabled(routine.id, !routine.isEnabled)
    error.value = result.error
    if (result.sessionId) emit('started', result.sessionId)
  } finally {
    busyId.value = null
  }
}

const create = async (): Promise<void> => {
  if (!isReady.value || !environmentId.value) return
  isCreating.value = true
  error.value = null
  try {
    const result = await window.api.createRoutine({
      name: name.value.trim(),
      cron: cron.value.trim(),
      prompt: prompt.value.trim(),
      model: model.value,
      environmentId: environmentId.value
    })
    error.value = result.error
    if (result.sessionId) emit('started', result.sessionId)
  } finally {
    isCreating.value = false
  }
}

const formatTime = (iso: string | null): string => (iso ? new Date(iso).toLocaleString() : '–')
const statusText = (status: string | null): string =>
  status?.replace('ROUTINE_RUN_STATUS_', '').toLowerCase() ?? '–'
</script>

<template>
  <div class="modal" @click.self="emit('close')">
    <div class="dialog">
      <header>
        <h2>Scheduled actions</h2>
        <button class="btn ghost" :disabled="isLoading" @click="load">Refresh</button>
        <button class="x" title="Close" @click="emit('close')">✕</button>
      </header>
      <p class="hint">
        Cloud routines from claude.ai, read by a short Haiku session. Pause, Resume and Create open
        a Haiku session that asks you to approve the change. The API cannot delete a routine: pause
        it here or delete it on claude.ai. Cron times are UTC.
      </p>
      <div v-if="isLoading" class="muted"><span class="spin" />Reading routines…</div>
      <p v-else-if="!routines.length && !error" class="muted">No routines.</p>
      <ul class="list">
        <li v-for="r in routines" :key="r.id" class="row" :class="{ off: !r.isEnabled }">
          <div class="main">
            <b>{{ r.name }}</b>
            <span class="meta"
              >{{ r.cron }} · {{ r.model }} · next
              {{ r.isEnabled ? formatTime(r.nextRunAt) : 'paused' }} · last
              {{ statusText(r.lastStatus) }}</span
            >
            <span class="prompt" :title="r.prompt">{{ r.prompt }}</span>
          </div>
          <button class="btn ghost" :disabled="busyId !== null" @click="toggle(r)">
            {{ busyId === r.id ? '…' : r.isEnabled ? 'Pause' : 'Resume' }}
          </button>
        </li>
      </ul>
      <div v-if="error" class="warn">{{ error }}</div>
      <template v-if="isAdding">
        <label class="field"
          ><span>Name</span><input v-model="name" :disabled="isCreating"
        /></label>
        <label class="field"
          ><span>Cron</span
          ><input
            v-model="cron"
            :disabled="isCreating"
            placeholder="min hour day month weekday (UTC)"
        /></label>
        <label class="field">
          <span>Model</span>
          <select v-model="model" :disabled="isCreating">
            <option v-for="m in MODELS" :key="m" :value="m">{{ m }}</option>
          </select>
        </label>
        <textarea v-model="prompt" rows="4" :disabled="isCreating" placeholder="Prompt" />
        <p v-if="!environmentId" class="warn">
          No cloud environment is known yet: create the first routine on claude.ai.
        </p>
      </template>
      <div class="btns">
        <span v-if="isCreating" class="muted"><span class="spin" />Creating…</span>
        <button v-if="!isAdding" class="btn primary" :disabled="isLoading" @click="isAdding = true">
          Add
        </button>
        <template v-else>
          <button class="btn ghost" :disabled="isCreating" @click="isAdding = false">Cancel</button>
          <button class="btn primary" :disabled="!isReady" @click="create">Create</button>
        </template>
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
  width: min(680px, 100%);
  max-height: 100%;
  overflow-y: auto;
  padding: 16px 18px;
  background: var(--bg-3);
  border: 1px solid var(--line-2);
  border-radius: 12px;
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
}
h2 {
  margin: 0 auto 0 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--text);
}
.x {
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
.list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  background: var(--bg-2);
  border: 1px solid var(--line);
  border-radius: 8px;
}
.row.off {
  opacity: 0.6;
}
.main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 12px;
  color: var(--text);
}
.meta {
  color: var(--text-3);
}
.prompt {
  overflow: hidden;
  color: var(--text-4);
  white-space: nowrap;
  text-overflow: ellipsis;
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
.warn {
  margin: 0;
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
  margin: 0 auto 0 0;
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
