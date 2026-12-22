<script setup lang="ts">
import type { AgentStep } from '../../types'

defineProps<{ steps: AgentStep[] }>()
</script>

<template>
  <ol class="steps">
    <li v-for="(s, i) in steps" :key="i" :class="s.role">
      <div class="who">{{ s.role === 'user' ? (i === 0 ? 'Brief' : 'Input') : 'Agent' }}</div>
      <p v-if="s.text" class="txt">{{ s.text }}</p>
      <div v-if="s.tools.length" class="tchips">
        <span v-for="(t, j) in s.tools" :key="j" class="tchip">{{ t }}</span>
      </div>
    </li>
  </ol>
</template>

<style scoped>
.steps {
  flex: 1;
  overflow-y: auto;
  list-style: none;
  margin: 0;
  padding: 12px 18px 24px;
}
.steps li {
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}
.who {
  margin-bottom: 4px;
  font: 600 11.5px var(--font-ui);
  color: var(--text-4);
}
.steps li.user .who {
  color: var(--info);
}
.txt {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
  line-height: 1.55;
  color: var(--text-2);
  user-select: text;
}
.tchips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}
.tchip {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 1px 7px;
  font: 11.5px var(--font-mono);
  color: var(--text-3);
  background: var(--bg-3);
  border-radius: 5px;
}
</style>
