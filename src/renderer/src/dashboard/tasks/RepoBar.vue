<script setup lang="ts">
import { computed, ref } from 'vue'
import type { TicketRepo } from '../../types'
import Icon from '../ui/Icon.vue'
import { useEscapeClose } from '../ui/escape'

defineProps<{ repos: TicketRepo[]; selected: string | null; hidden: string[] }>()
const emit = defineEmits<{
  select: [path: string]
  add: []
  change: [path: string, action: 'remove' | 'hide' | 'unhide']
}>()

const HIDDEN_MENU = 'hidden-repos'
const openMenu = ref<string | null>(null)
const toIsMenuOpen = (): boolean => openMenu.value !== null
const isMenuOpen = computed(toIsMenuOpen)
const closeMenu = (): void => {
  openMenu.value = null
}
useEscapeClose(isMenuOpen, closeMenu)
const toggleMenu = (id: string): void => {
  openMenu.value = openMenu.value === id ? null : id
}
const selectRepo = (path: string): void => emit('select', path)
const addRepo = (): void => emit('add')
const dropRepo = (repo: TicketRepo): void => {
  closeMenu()
  emit('change', repo.path, repo.isManual ? 'remove' : 'hide')
}
const unhideRepo = (path: string): void => {
  closeMenu()
  emit('change', path, 'unhide')
}
const folderName = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path
</script>

<template>
  <nav class="repobar">
    <span v-for="r in repos" :key="r.path" class="chip">
      <button
        :class="{ on: r.path === selected }"
        :title="r.branch ? `${r.path} · ${r.branch}` : r.path"
        @click="selectRepo(r.path)"
      >
        <Icon name="folder" :size="14" />{{ r.label }}<span class="count">{{ r.count }}</span>
      </button>
      <button
        class="more"
        :class="{ on: openMenu === r.path }"
        title="Repository actions"
        aria-label="Repository actions"
        @click="toggleMenu(r.path)"
      >
        <Icon name="more" :size="14" />
      </button>
      <div v-if="openMenu === r.path" class="menu">
        <button class="item" @click="dropRepo(r)">
          {{ r.isManual ? 'Remove from this ticket' : 'Hide from this ticket' }}
        </button>
      </div>
    </span>
    <button class="add" title="Add another repository to this ticket" @click="addRepo">
      <Icon name="plus" :size="14" />Add repo
    </button>
    <span v-if="hidden.length" class="chip">
      <button
        :class="{ on: openMenu === HIDDEN_MENU }"
        title="Repositories hidden from this ticket"
        @click="toggleMenu(HIDDEN_MENU)"
      >
        Hidden ({{ hidden.length }})
      </button>
      <div v-if="openMenu === HIDDEN_MENU" class="menu">
        <button
          v-for="path in hidden"
          :key="path"
          class="item"
          :title="path"
          @click="unhideRepo(path)"
        >
          Show {{ folderName(path) }}
        </button>
      </div>
    </span>
    <div v-if="isMenuOpen" class="scrim" @click="closeMenu" />
  </nav>
</template>

<style scoped>
.repobar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  min-height: 38px;
  padding: 0 10px;
  align-items: center;
  border-bottom: 1px solid var(--line);
}
.chip {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.repobar button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  font: 500 12.5px var(--font-ui);
  color: var(--text-4);
  background: none;
  border: none;
  border-radius: 6px;
  cursor: pointer;
}
.repobar button:hover {
  color: var(--text-2);
}
.repobar button.on {
  color: var(--text);
  background: var(--bg-3);
}
.repobar button.more {
  padding: 0 4px;
}
.count {
  padding: 0 6px;
  font-size: 11px;
  line-height: 16px;
  color: var(--text-3);
  background: var(--bg-4);
  border-radius: 8px;
}
.scrim {
  position: fixed;
  inset: 0;
  z-index: 29;
}
.menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  min-width: 200px;
  padding: 5px;
  background: var(--bg-2);
  border: 1px solid var(--line-2);
  border-radius: 10px;
  box-shadow: var(--shadow);
}
.repobar .menu .item {
  width: 100%;
  justify-content: flex-start;
  color: var(--text);
}
.repobar .menu .item:hover {
  background: var(--bg-4);
}
</style>
