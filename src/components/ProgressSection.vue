<template>
  <div class="progress-section">
    <!-- Phase stepper -->
    <div class="phase-stepper">
      <template v-for="(label, i) in phases" :key="label">
        <div class="phase" :class="{ active: phaseIndex === i, done: phaseIndex > i }">
          <span class="phase-dot">{{ phaseIndex > i ? '✓' : i + 1 }}</span>
          <span class="phase-label">{{ label }}</span>
        </div>
        <div v-if="i < phases.length - 1" class="phase-line" :class="{ done: phaseIndex > i }"></div>
      </template>
    </div>

    <!-- Progress bar -->
    <oc-progress indeterminate />

    <!-- Status line -->
    <div class="progress-status">
      <span class="status-phase">{{ progress.phaseLabel }}</span>
      <span v-if="progress.detail" class="status-detail">· {{ progress.detail }}</span>
      <span class="status-counts">
        {{ progress.filesCollected }} {{ $gettext('files') }}
        <template v-if="progress.foldersWalked"> · {{ progress.foldersWalked }} {{ $gettext('folders') }}</template>
      </span>
    </div>

    <!-- Cancel -->
    <div class="progress-actions">
      <oc-button appearance="outline" size="small" @click="$emit('cancel')">
        {{ $gettext('Cancel scan') }}
      </oc-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useGettext } from 'vue3-gettext'

const { $gettext } = useGettext()

const props = defineProps<{
  progress: {
    phase: number
    phaseLabel: string
    progress: number
    filesCollected: number
    foldersWalked: number
    detail?: string
  }
}>()
defineEmits<{ (e: 'cancel'): void }>()

const phases = ['Discovering', 'Grouping', 'Matching', 'Verifying']
const phaseIndex = computed(() => props.progress.phase)
</script>

<style scoped>
.progress-section {
  background: var(--oc-role-surface, #fff);
  border: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 25%, transparent);
  border-radius: 0.75rem;
  padding: 1.25rem 1.5rem;
  margin-bottom: 1.5rem;
}

.phase-stepper {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  margin-bottom: 1.25rem;
}
.phase {
  display: flex;
  align-items: center;
  gap: 0.375rem;
}
.phase-dot {
  width: 1.75rem;
  height: 1.75rem;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 0.75rem;
  font-weight: 700;
  background: color-mix(in srgb, var(--oc-role-outline, #70787c) 18%, transparent);
  color: var(--oc-role-outline, #70787c);
  transition: all 0.2s;
}
.phase.active .phase-dot {
  background: var(--oc-role-primary, #e2baff);
  color: var(--oc-role-on-primary, #20434f);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--oc-role-primary, #e2baff) 25%, transparent);
}
.phase.done .phase-dot {
  background: var(--oc-role-success, #059669);
  color: var(--oc-role-on-success, #fff);
}
.phase-label {
  font-size: 0.8125rem;
  font-weight: 500;
  color: var(--oc-role-on-surface-variant, #40484c);
}
.phase.active .phase-label { color: var(--oc-role-on-surface, #191c1d); }
.phase-line {
  flex: 1;
  height: 2px;
  background: color-mix(in srgb, var(--oc-role-outline, #70787c) 20%, transparent);
  margin: 0 0.5rem;
  border-radius: 2px;
}
.phase-line.done { background: var(--oc-role-success, #059669); }

.progress-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 0.75rem;
  font-size: 0.8125rem;
}
.status-phase { font-weight: 600; color: var(--oc-role-on-surface, #191c1d); }
.status-detail { color: var(--oc-role-on-surface-variant, #40484c); }
.status-counts { color: var(--oc-role-outline, #70787c); }

.progress-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 1rem;
}

@media (max-width: 640px) {
  .progress-section {
    padding: 1rem;
    margin-bottom: 1rem;
  }
  .phase-stepper {
    gap: 0.125rem;
    margin-bottom: 0.75rem;
  }
  .phase-dot {
    width: 1.5rem;
    height: 1.5rem;
    font-size: 0.625rem;
  }
  .phase-label {
    font-size: 0.6875rem;
  }
  .phase-line {
    margin: 0 0.25rem;
  }
  .progress-status {
    flex-wrap: wrap;
    gap: 0.25rem;
  }
}
</style>
