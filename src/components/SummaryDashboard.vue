<template>
  <div class="summary-dashboard">
    <!-- Headline: wasted space -->
    <div class="headline">
      <span class="headline-value">{{ formatBytes(result.wastedBytes) }}</span>
      <span class="headline-label">{{ $gettext('wasted space') }}</span>
    </div>

    <!-- Secondary stats -->
    <div class="stats-row">
      <div class="stat">
        <span class="stat-value">{{ result.groups.length }}</span>
        <span class="stat-label">{{ $gettext('Groups') }}</span>
      </div>
      <div class="stat-divider"></div>
      <div class="stat">
        <span class="stat-value">{{ result.duplicateFiles }}</span>
        <span class="stat-label">{{ $gettext('Duplicate files') }}</span>
      </div>
      <div class="stat-divider"></div>
      <div class="stat">
        <span class="stat-value">{{ result.totalFiles }}</span>
        <span class="stat-label">{{ $gettext('Files scanned') }}</span>
      </div>
    </div>

    <!-- File type breakdown -->
    <div v-if="breakdown.length > 0" class="breakdown">
      <div class="breakdown-bar">
        <div
          v-for="seg in breakdown"
          :key="seg.category"
          class="breakdown-seg"
          :style="{ width: `${seg.pct}%`, background: seg.color }"
          :title="`${seg.label}: ${formatBytes(seg.bytes)}`"
        ></div>
      </div>
      <div class="breakdown-legend">
        <span v-for="seg in breakdown" :key="seg.category" class="legend-item">
          <span class="legend-swatch" :style="{ background: seg.color }"></span>
          {{ seg.icon }} {{ seg.label }}
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useGettext } from 'vue3-gettext'
import type { DetectionResult } from '../lib/detection'
import { categorize, CATEGORY_META, formatBytes } from '../lib/fileTypes'

const { $gettext } = useGettext()

const props = defineProps<{ result: DetectionResult }>()

const breakdown = computed(() => {
  const totals = new Map<string, number>()
  for (const group of props.result.groups) {
    const cat = categorize(group.files[0].path)
    totals.set(cat, (totals.get(cat) ?? 0) + group.wastedBytes)
  }
  const sum = [...totals.values()].reduce((a, b) => a + b, 0) || 1
  return [...totals.entries()]
    .map(([category, bytes]) => ({
      category,
      label: CATEGORY_META[category as keyof typeof CATEGORY_META].label,
      icon: CATEGORY_META[category as keyof typeof CATEGORY_META].icon,
      color: CATEGORY_META[category as keyof typeof CATEGORY_META].color,
      bytes,
      pct: (bytes / sum) * 100
    }))
    .sort((a, b) => b.bytes - a.bytes)
})
</script>

<style scoped>
.summary-dashboard {
  background: var(--oc-role-surface, #fff);
  border: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 20%, transparent);
  border-radius: 0.75rem;
  padding: 1.5rem;
  margin-bottom: 1.25rem;
}

.headline {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  margin-bottom: 1.25rem;
}
.headline-value {
  font-size: 2.5rem;
  font-weight: 700;
  color: var(--oc-role-on-surface, #191c1d);
  line-height: 1;
}
.headline-label {
  font-size: 0.9375rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}

.stats-row {
  display: flex;
  align-items: center;
  gap: 1.5rem;
  margin-bottom: 1.25rem;
}
.stat { display: flex; flex-direction: column; gap: 0.125rem; }
.stat-value {
  font-size: 1.375rem;
  font-weight: 600;
  color: var(--oc-role-on-surface, #191c1d);
}
.stat-label {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant, #40484c);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.stat-divider {
  width: 1px;
  height: 2rem;
  background: color-mix(in srgb, var(--oc-role-outline, #70787c) 20%, transparent);
}

.breakdown-bar {
  display: flex;
  height: 0.625rem;
  border-radius: 999px;
  overflow: hidden;
  background: color-mix(in srgb, var(--oc-role-outline, #70787c) 12%, transparent);
}
.breakdown-seg { height: 100%; transition: width 0.3s; }

.breakdown-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  margin-top: 0.75rem;
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.8125rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}
.legend-swatch {
  width: 0.625rem;
  height: 0.625rem;
  border-radius: 2px;
}

@media (max-width: 640px) {
  .summary-dashboard {
    padding: 1rem;
    margin-bottom: 0.75rem;
  }
  .headline {
    margin-bottom: 0.75rem;
  }
  .headline-value {
    font-size: 1.75rem;
  }
  .stats-row {
    gap: 0.75rem;
    margin-bottom: 0.75rem;
  }
  .stat-value {
    font-size: 1.125rem;
  }
  .stat-divider {
    height: 1.5rem;
  }
  .breakdown-legend {
    gap: 0.5rem;
  }
}
</style>
