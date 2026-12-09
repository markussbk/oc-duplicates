<template>
  <div class="group-card" :class="{ expanded }">
    <!-- Collapsed header -->
    <div class="card-header" @click="expanded = !expanded">
      <span class="card-icon">{{ icon }}</span>
      <div class="card-title">
        <span class="card-name">{{ displayName }}</span>
      </div>
      <div class="card-meta">
        <span class="meta-size">{{ formatBytes(group.size) }} × {{ group.files.length }}</span>
        <span class="meta-wasted">{{ formatBytes(group.wastedBytes) }} {{ $gettext('wasted') }}</span>
      </div>
      <oc-icon name="arrow-down-circle" class="expand-icon" :class="{ rotated: expanded }" />
    </div>

    <!-- Expanded content -->
    <div v-if="expanded" class="card-body">
      <div class="file-list">
        <div
          v-for="(file, idx) in sortedFiles"
          :key="file.path"
          class="file-row"
          :class="{ selected: isSelected(idx), keep: isKeepCandidate(idx) }"
        >
          <oc-checkbox
            :model-value="isSelected(idx)"
            :disabled="isKeepCandidate(idx)"
            @update:model-value="toggleSelect(idx)"
            label=""
          />
          <span class="file-icon">{{ icon }}</span>
          <div class="file-info" @click="openFile(file)" role="button" :title="$gettext('Open in Files')">
            <span class="file-name">{{ fileName(file) }}</span>
            <span class="file-path">{{ file.path }}</span>
          </div>
          <span class="file-size">{{ formatBytes(file.size) }}</span>
          <span class="file-date">{{ formatDate(file.mtime) }}</span>
          <oc-icon
            v-if="fileErrors[file.path]"
            name="warning"
            class="file-error"
            :title="fileErrors[file.path]"
          />
        </div>
      </div>

      <div class="card-actions">
        <label class="keep-hint">
          <oc-checkbox v-model="keepOldest" label="" />
          {{ $gettext('Keep oldest, select the rest') }}
        </label>
        <oc-button
          appearance="filled"
          size="small"
          :disabled="selectedCount === 0 || deleting"
          @click="$emit('request-delete', group.id, selectedPaths)"
        >
          {{ deleting ? $gettext('Deleting…') : $gettext(`Delete ${selectedCount} selected`) }}
        </oc-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { DuplicateGroup, DetectedFile } from '../lib/detection'
import { categoryIcon, formatBytes } from '../lib/fileTypes'
import { navigateToFile } from '../lib/navigate'

const { $gettext } = useGettext()

const props = defineProps<{
  group: DuplicateGroup
  deleting?: boolean
  fileErrors?: Record<string, string>
}>()
defineEmits<{ (e: 'request-delete', groupId: string, paths: string[]): void }>()

const expanded = ref(false)
const selected = ref(new Set<number>())
const keepOldest = ref(true)

const sortedFiles = computed<DetectedFile[]>(() =>
  [...props.group.files].sort((a, b) => a.mtime - b.mtime)
)

// When "keep oldest" is toggled, auto-select all non-oldest files
watch(keepOldest, (val) => {
  if (val) {
    const s = new Set<number>()
    for (let i = 1; i < sortedFiles.value.length; i++) s.add(i)
    selected.value = s
  } else {
    selected.value = new Set()
  }
}, { immediate: true })

const icon = computed(() => categoryIcon(props.group.files[0].path))
const displayName = computed(() => fileName(props.group.files[0]))

function fileName(f: DetectedFile): string {
  return f.path.split('/').pop() ?? f.path
}

function isSelected(idx: number): boolean {
  return selected.value.has(idx)
}
function isKeepCandidate(idx: number): boolean {
  // The oldest file (index 0 after sorting) is the keep candidate.
  return keepOldest.value && idx === 0
}
function toggleSelect(idx: number): void {
  if (isKeepCandidate(idx)) return
  const s = new Set(selected.value)
  if (s.has(idx)) s.delete(idx)
  else s.add(idx)
  selected.value = s
}

const selectedCount = computed(() => selected.value.size)
const selectedPaths = computed(() =>
  [...selected.value].map((i) => sortedFiles.value[i].path)
)

function formatDate(ms: number): string {
  if (!ms) return ''
  return new Date(ms).toLocaleDateString()
}

function openFile(file: DetectedFile): void {
  navigateToFile(file.path, file.id)
}
</script>

<style scoped>
.group-card {
  background: var(--oc-role-surface, #fff);
  border: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 20%, transparent);
  border-radius: 0.625rem;
  margin-bottom: 0.75rem;
  overflow: hidden;
  transition: border-color 0.15s;
}
.group-card:hover {
  border-color: color-mix(in srgb, var(--oc-role-primary, #e2baff) 50%, transparent);
}

.card-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.875rem 1rem;
  cursor: pointer;
  user-select: none;
}
.card-icon { font-size: 1.5rem; }
.card-title {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}
.card-name {
  font-weight: 600;
  font-size: 0.9375rem;
  color: var(--oc-role-on-surface, #191c1d);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.125rem;
  flex-shrink: 0;
}
.meta-size {
  font-size: 0.8125rem;
  font-weight: 600;
  color: var(--oc-role-on-surface, #191c1d);
}
.meta-wasted {
  font-size: 0.75rem;
  color: var(--oc-role-warning, #d97706);
}
.expand-icon {
  transition: transform 0.2s;
  color: var(--oc-role-outline, #70787c);
  flex-shrink: 0;
}
.expand-icon.rotated { transform: rotate(180deg); }

.card-body {
  border-top: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 15%, transparent);
  padding: 0.5rem 1rem 1rem;
}

.file-list { display: flex; flex-direction: column; }
.file-row {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.5rem 0;
  border-bottom: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 10%, transparent);
}
.file-row:last-child { border-bottom: none; }
.file-row.selected {
  background: color-mix(in srgb, var(--oc-role-primary, #e2baff) 8%, transparent);
}
.file-row.keep { opacity: 0.75; }

.file-icon { font-size: 1.125rem; flex-shrink: 0; }
.file-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  cursor: pointer;
  border-radius: 0.25rem;
  padding: 0.125rem 0.25rem;
  margin: -0.125rem -0.25rem;
  transition: background 0.15s;
}
.file-info:hover {
  background: color-mix(in srgb, var(--oc-role-primary, #e2baff) 10%, transparent);
}
.file-name {
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--oc-role-on-surface, #191c1d);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.file-path {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant, #40484c);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.file-size {
  font-size: 0.8125rem;
  color: var(--oc-role-on-surface-variant, #40484c);
  flex-shrink: 0;
  min-width: 4rem;
  text-align: right;
}
.file-date {
  font-size: 0.75rem;
  color: var(--oc-role-outline, #70787c);
  flex-shrink: 0;
  min-width: 5.5rem;
  text-align: right;
}
.file-error { color: var(--oc-role-warning, #d97706); flex-shrink: 0; }

.card-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-top: 0.75rem;
  flex-wrap: wrap;
}
.keep-hint {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  color: var(--oc-role-on-surface-variant, #40484c);
  cursor: pointer;
}

@media (max-width: 640px) {
  .card-header {
    padding: 0.75rem 0.75rem;
    gap: 0.5rem;
  }
  .card-icon { font-size: 1.25rem; }
  .card-meta {
    flex-direction: row;
    gap: 0.5rem;
  }
  .meta-size { font-size: 0.75rem; }
  .meta-wasted { font-size: 0.6875rem; }
  .card-body {
    padding: 0.5rem 0.75rem 0.75rem;
  }
  .file-row {
    gap: 0.5rem;
  }
  .file-date {
    display: none;
  }
  .file-size {
    min-width: 3.5rem;
    font-size: 0.75rem;
  }
  .card-actions {
    flex-direction: column;
    align-items: stretch;
  }
}
</style>
