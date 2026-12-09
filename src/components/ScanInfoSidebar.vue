<template>
  <aside class="scan-sidebar">
    <div class="sidebar-header">
      <span class="sidebar-title">{{ $gettext('Scan info') }}</span>
    </div>

    <div class="sidebar-body">
      <!-- Last scan -->
      <div class="scan-meta">
        <div class="meta-label">{{ $gettext('Last scan') }}</div>
        <template v-if="scannedAt">
          <div class="meta-date">{{ formattedDate }}</div>
          <div class="meta-time">{{ formattedTime }}</div>
        </template>
        <div v-else class="meta-empty">{{ $gettext('No scan yet') }}</div>
      </div>

      <!-- Stats -->
      <div v-if="result" class="scan-stats">
        <div class="stat-row">
          <span class="stat-value">{{ result.groups.length }}</span>
          <span class="stat-label">{{
            result.groups.length === 1 ? $gettext('duplicate group') : $gettext('duplicate groups')
          }}</span>
        </div>
        <div class="stat-row">
          <span class="stat-value">{{ result.duplicateFiles }}</span>
          <span class="stat-label">{{ $gettext('duplicate files') }}</span>
        </div>
        <div class="stat-row">
          <span class="stat-value">{{ formatBytes(result.wastedBytes) }}</span>
          <span class="stat-label">{{ $gettext('recoverable') }}</span>
        </div>
        <div class="stat-row">
          <span class="stat-value">{{ result.totalFiles }}</span>
          <span class="stat-label">{{ $gettext('files scanned') }}</span>
        </div>
      </div>
    </div>

    <div class="sidebar-settings">
      <label class="setting-row">
        <oc-checkbox v-model="notifEnabled" label="OS notifications" :label-hidden="true" />
        <span class="setting-label">{{ $gettext('OS notifications') }}</span>
      </label>
    </div>

    <div class="sidebar-footer">
      <oc-button appearance="filled" :disabled="scanning" @click="$emit('rescan')">
        {{ $gettext('Rescan') }}
      </oc-button>
      <oc-button appearance="outline" @click="$emit('clear')">
        {{ $gettext('Clear cache') }}
      </oc-button>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { DetectionResult } from '../lib/detection'
import { formatBytes } from '../lib/fileTypes'
import { isNotificationPreferred, setNotificationPreferred } from '../lib/notification'

const { $gettext } = useGettext()

const props = defineProps<{
  scannedAt: string | null
  result: DetectionResult | null
  scanning: boolean
}>()
defineEmits<{ (e: 'rescan'): void; (e: 'clear'): void }>()

const notifEnabled = ref(isNotificationPreferred())
watch(notifEnabled, (val) => setNotificationPreferred(val))

const formattedDate = computed(() => {
  if (!props.scannedAt) return ''
  return new Date(props.scannedAt).toLocaleDateString()
})
const formattedTime = computed(() => {
  if (!props.scannedAt) return ''
  return new Date(props.scannedAt).toLocaleTimeString()
})
</script>

<style scoped>
.scan-sidebar {
  width: 18rem;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background: var(--oc-role-surface-container, #f5f3ff);
  border-right: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 15%, transparent);
  overflow-y: auto;
}

.sidebar-header {
  padding: 1.25rem 1.25rem 0.75rem;
}
.sidebar-title {
  font-size: 0.8125rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--oc-role-on-surface-variant, #40484c);
}

.sidebar-body {
  flex: 1;
  padding: 0 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.meta-label {
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--oc-role-outline, #70787c);
  margin-bottom: 0.375rem;
}
.meta-date {
  font-size: 1rem;
  font-weight: 600;
  color: var(--oc-role-on-surface, #191c1d);
}
.meta-time {
  font-size: 0.8125rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}
.meta-empty {
  font-size: 0.8125rem;
  color: var(--oc-role-outline, #70787c);
  font-style: italic;
}

.scan-stats { display: flex; flex-direction: column; gap: 0.75rem; }
.stat-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
}
.stat-row .stat-value {
  font-size: 1.125rem;
  font-weight: 700;
  color: var(--oc-role-on-surface, #191c1d);
}
.stat-row .stat-label {
  font-size: 0.8125rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}

.sidebar-settings {
  padding: 0 1.25rem 0.75rem;
}
.setting-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
}
.setting-label {
  font-size: 0.8125rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}

.sidebar-footer {
  padding: 1rem 1.25rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

@media (max-width: 640px) {
  .scan-sidebar {
    width: 100%;
    border-right: none;
    border-bottom: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 15%, transparent);
  }
  .sidebar-header {
    padding: 0.5rem 1rem 0.25rem;
  }
  .sidebar-title {
    font-size: 0.75rem;
  }
  .sidebar-body {
    padding: 0 1rem;
    gap: 0.5rem;
  }
  .scan-stats {
    display: none;
  }
  .meta-label {
    margin-bottom: 0.125rem;
    font-size: 0.6875rem;
  }
  .meta-date,
  .meta-time {
    display: inline;
    font-size: 0.8125rem;
  }
  .meta-date::after {
    content: ' ';
  }
  .sidebar-settings {
    padding: 0 1rem 0.25rem;
  }
  .sidebar-footer {
    padding: 0.5rem 1rem 0.75rem;
    flex-direction: row;
    gap: 0.5rem;
  }
  .sidebar-footer :deep(.oc-button) {
    flex: 1;
  }
}
</style>
