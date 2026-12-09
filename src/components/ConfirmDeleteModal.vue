<template>
  <Teleport to="body">
    <div v-if="visible" class="modal-overlay" @click.self="$emit('cancel')">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3>{{ $gettext('Confirm deletion') }}</h3>
          <oc-icon name="close" class="modal-close" @click="$emit('cancel')" />
        </div>

        <div class="modal-body">
          <p class="modal-summary">
            {{ $gettext('You are about to delete') }}
            <strong> {{ files.length }} {{ files.length === 1 ? $gettext('file') : $gettext('files') }}</strong>
            {{ $gettext('totaling') }}
            <strong> {{ formatBytes(totalBytes) }}</strong>.
          </p>
          <p class="modal-warning">{{ $gettext('This action cannot be undone.') }}</p>

          <div class="modal-file-list">
            <div v-for="file in files" :key="file.path" class="modal-file">
              <oc-icon name="delete" class="modal-file-icon" />
              <div class="modal-file-info">
                <span class="modal-file-name">{{ file.name }}</span>
                <span class="modal-file-path">{{ file.path }}</span>
              </div>
              <span class="modal-file-size">{{ formatBytes(file.size) }}</span>
            </div>
          </div>
        </div>

        <div class="modal-footer">
          <oc-button appearance="outline" size="small" @click="$emit('cancel')" :disabled="deleting">
            {{ $gettext('Cancel') }}
          </oc-button>
          <oc-button appearance="filled" size="small" variation="danger" @click="$emit('confirm')" :disabled="deleting">
            <oc-spinner v-if="deleting" class="btn-spinner" />
            {{ deleting ? $gettext('Deleting…') : $gettext('Delete') }}
          </oc-button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useGettext } from 'vue3-gettext'
import { formatBytes } from '../lib/fileTypes'

export interface DeleteFileItem {
  name: string
  path: string
  size: number
}

const { $gettext } = useGettext()

const props = defineProps<{
  visible: boolean
  files: DeleteFileItem[]
  deleting: boolean
}>()
defineEmits<{ (e: 'confirm'): void; (e: 'cancel'): void }>()

const totalBytes = computed(() => props.files.reduce((sum, f) => sum + f.size, 0))
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: color-mix(in srgb, #000 50%, transparent);
  display: grid;
  place-items: center;
  z-index: 2000;
  padding: 1rem;
}

.modal {
  background: var(--oc-role-surface, #fff);
  border-radius: 0.75rem;
  width: 100%;
  max-width: 32rem;
  max-height: 85vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 20px 50px color-mix(in srgb, #000 30%, transparent);
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1.25rem 1.5rem 0.75rem;
}
.modal-header h3 {
  margin: 0;
  font-size: 1.125rem;
  color: var(--oc-role-on-surface, #191c1d);
}
.modal-close {
  color: var(--oc-role-outline, #70787c);
  cursor: pointer;
}
.modal-close:hover { color: var(--oc-role-on-surface, #191c1d); }

.modal-body {
  padding: 0 1.5rem;
  overflow-y: auto;
}
.modal-summary {
  font-size: 0.9375rem;
  color: var(--oc-role-on-surface, #191c1d);
  margin: 0 0 0.5rem;
}
.modal-warning {
  font-size: 0.8125rem;
  color: var(--oc-role-error, #ba1a1a);
  font-weight: 600;
  margin: 0 0 1rem;
}

.modal-file-list {
  max-height: 20rem;
  overflow-y: auto;
  border: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 15%, transparent);
  border-radius: 0.5rem;
}
.modal-file {
  display: flex;
  align-items: center;
  gap: 0.625rem;
  padding: 0.5rem 0.75rem;
  border-bottom: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 10%, transparent);
}
.modal-file:last-child { border-bottom: none; }
.modal-file-icon {
  color: var(--oc-role-outline, #70787c);
  flex-shrink: 0;
}
.modal-file-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}
.modal-file-name {
  font-size: 0.875rem;
  font-weight: 500;
  color: var(--oc-role-on-surface, #191c1d);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.modal-file-path {
  font-size: 0.75rem;
  color: var(--oc-role-on-surface-variant, #40484c);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.modal-file-size {
  font-size: 0.8125rem;
  color: var(--oc-role-on-surface-variant, #40484c);
  flex-shrink: 0;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 1rem 1.5rem 1.25rem;
}
.btn-spinner {
  width: 1em;
  height: 1em;
}
</style>
