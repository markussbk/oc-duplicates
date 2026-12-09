<template>
  <div class="filter-bar">
    <!-- Search -->
    <div class="filter-search">
      <input
        type="text"
        class="search-input"
        :value="search"
        :placeholder="$gettext('Search by filename…')"
        @input="$emit('update:search', ($event.target as HTMLInputElement).value)"
      />
    </div>

    <!-- Category pills -->
    <div class="filter-pills">
      <button
        v-for="cat in categories"
        :key="cat.value"
        class="pill"
        :class="{ active: category === cat.value }"
        @click="$emit('update:category', category === cat.value ? 'all' : cat.value)"
      >
        <span v-if="cat.icon" class="pill-icon">{{ cat.icon }}</span>
        {{ cat.label }}
      </button>
    </div>

    <!-- Sort -->
    <div class="filter-right">
      <select class="sort-select" :value="sortBy" @change="$emit('update:sortBy', ($event.target as HTMLSelectElement).value)">
        <option value="wasted">{{ $gettext('Sort: Wasted space') }}</option>
        <option value="name">{{ $gettext('Sort: Name') }}</option>
        <option value="copies">{{ $gettext('Sort: Copies') }}</option>
        <option value="date">{{ $gettext('Sort: Newest') }}</option>
      </select>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useGettext } from 'vue3-gettext'

const { $gettext } = useGettext()

defineProps<{
  search: string
  category: string
  sortBy: string
}>()
defineEmits<{
  (e: 'update:search', value: string): void
  (e: 'update:category', value: string): void
  (e: 'update:sortBy', value: string): void
}>()

const categories = [
  { value: 'all', label: 'All', icon: '' },
  { value: 'image', label: 'Images', icon: '🖼️' },
  { value: 'video', label: 'Video', icon: '🎬' },
  { value: 'audio', label: 'Audio', icon: '🎵' },
  { value: 'document', label: 'Docs', icon: '📄' },
  { value: 'archive', label: 'Archives', icon: '📦' },
  { value: 'code', label: 'Code', icon: '💻' },
  { value: 'other', label: 'Other', icon: '📁' }
]
</script>

<style scoped>
.filter-bar {
  display: flex;
  align-items: center;
  gap: 1rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
}

.filter-search { flex: 1; min-width: 180px; }
.search-input {
  width: 100%;
  padding: 0.5rem 0.75rem;
  border: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 30%, transparent);
  border-radius: 0.375rem;
  font-size: 0.875rem;
  background: var(--oc-role-surface, #fff);
  color: var(--oc-role-on-surface, #191c1d);
  outline: none;
  transition: border-color 0.15s;
}
.search-input:focus {
  border-color: var(--oc-role-primary, #e2baff);
}
.search-input::placeholder {
  color: var(--oc-role-outline, #70787c);
}

.filter-pills {
  display: flex;
  gap: 0.375rem;
  flex-wrap: wrap;
}
.pill {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.375rem 0.75rem;
  border: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 25%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--oc-role-on-surface-variant, #40484c);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
}
.pill:hover {
  border-color: var(--oc-role-primary, #e2baff);
  color: var(--oc-role-on-surface, #191c1d);
}
.pill.active {
  background: var(--oc-role-primary, #e2baff);
  border-color: var(--oc-role-primary, #e2baff);
  color: var(--oc-role-on-primary, #20434f);
}
.pill-icon { font-size: 0.875rem; }

.filter-right { margin-left: auto; }
.sort-select {
  padding: 0.5rem 0.75rem;
  border: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 30%, transparent);
  border-radius: 0.375rem;
  font-size: 0.8125rem;
  background: var(--oc-role-surface, #fff);
  color: var(--oc-role-on-surface, #191c1d);
  cursor: pointer;
}

@media (max-width: 640px) {
  .filter-bar {
    gap: 0.5rem;
  }
  .filter-search {
    min-width: 0;
    flex: 1 1 100%;
  }
  .filter-pills {
    flex: 1 1 100%;
    overflow-x: auto;
    flex-wrap: nowrap;
    -webkit-overflow-scrolling: touch;
    padding-bottom: 0.25rem;
  }
  .pill {
    flex-shrink: 0;
  }
  .filter-right {
    margin-left: 0;
    flex: 1 1 100%;
  }
  .sort-select {
    width: 100%;
  }
}
</style>
