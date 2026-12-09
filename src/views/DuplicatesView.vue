<template>
  <div class="duplicates-view">
    <ScanInfoSidebar
      :scanned-at="scannedAt"
      :result="result"
      :scanning="scanning"
      @rescan="startScan"
      @clear="clearCache"
    />
    <main class="duplicates-content ext:p-4">
      <!-- Header -->
      <div class="page-header">
        <h1>{{ $gettext('Duplicate Files') }}</h1>
      </div>

      <!-- Resume banner -->
      <oc-notification-message
        v-if="hasCheckpoint && !scanning"
        status="primary"
        class="resume-banner"
        :title="$gettext('Previous scan interrupted')"
        :message="$gettext('A scan was in progress when you last left. Resume it from where it stopped.')"
        :timeout="0"
        @close="discardCheckpoint"
      >
        <template #actions>
          <div class="resume-actions">
            <oc-button appearance="filled" size="small" @click="resumeScan">{{ $gettext('Resume') }}</oc-button>
            <oc-button appearance="outline" size="small" @click="discardCheckpoint">{{ $gettext('Dismiss') }}</oc-button>
          </div>
        </template>
      </oc-notification-message>

      <!-- Error -->
      <oc-notification-message
        v-if="error"
        status="danger"
        class="error-banner"
        :title="$gettext('Error')"
        :message="error"
        :timeout="0"
        @close="error = null"
      />

      <!-- Progress -->
      <ProgressSection v-if="scanning" :progress="progress" @cancel="cancelScan" />

      <!-- Results -->
      <template v-if="result && !scanning">
        <SummaryDashboard :result="result" />

        <div v-if="result.groups.length === 0" class="no-duplicates">
          <oc-icon name="check-circle" scale="3" class="no-dup-icon" />
          <h3>{{ $gettext('No duplicate files found') }}</h3>
          <p>{{ $gettext('Your space is clean — every file is unique.') }}</p>
          <oc-button appearance="outline" @click="startScan">{{ $gettext('Scan again') }}</oc-button>
        </div>

        <template v-else>
          <div class="bulk-bar">
            <span class="bulk-summary">
              {{ visibleGroups.length }} {{ $gettext('groups') }} ·
              {{ totalDeleteableFiles }} {{ $gettext('files') }} ·
              <strong>{{ formatBytes(totalDeleteableBytes) }}</strong> {{ $gettext('recoverable') }}
            </span>
            <oc-button appearance="filled" class="bulk-delete-btn" @click="deleteAllKeepsOldest" :disabled="bulkDeleting">
              <oc-spinner v-if="bulkDeleting" class="btn-spinner" />
              {{ bulkDeleting ? $gettext('Deleting…') : $gettext('Delete all duplicates (keep oldest)') }}
            </oc-button>
          </div>

          <FilterBar v-model:search="searchQuery" v-model:category="filterCategory" v-model:sortBy="sortBy" />

          <div class="groups-list">
            <DuplicateGroupCard
              v-for="group in visibleGroups"
              :key="group.id"
              :group="group"
              :deleting="deletingGroups.has(group.id)"
              :file-errors="fileErrors[group.id] ?? {}"
              @request-delete="handleRequestDelete"
            />
          </div>
        </template>
      </template>

      <!-- Loading cache -->
      <div v-if="loading && !scanning && !result" class="loading-state">
        <oc-spinner size="xlarge" />
        <p>{{ $gettext('Loading…') }}</p>
      </div>

      <!-- Empty state -->
      <div v-if="!loading && !scanning && !result && !error && !hasCheckpoint" class="empty-state">
        <oc-icon name="search" scale="3" class="empty-icon" />
        <h3>{{ $gettext('Find and remove duplicate files') }}</h3>
        <p>{{ $gettext('Scan your space using OpenCloud’s pre-computed file checksums — no file contents are downloaded.') }}</p>
        <p class="empty-hint">{{ $gettext('Scans run in the background and can be resumed if interrupted.') }}</p>
        <oc-button appearance="filled" size="large" @click="startScan">{{ $gettext('Start Scan') }}</oc-button>
      </div>

      <!-- Delete confirmation modal -->
      <ConfirmDeleteModal
        :visible="deleteModal.visible"
        :files="deleteModal.files"
        :deleting="deleteModal.deleting"
        @confirm="confirmDelete"
        @cancel="deleteModal.visible = false"
      />
    </main>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, reactive, watch, onMounted, onUnmounted } from 'vue'
import { useAuthStore, useMessages } from '@opencloud-eu/web-pkg'
import { useGettext } from 'vue3-gettext'
import { OpenCloudClient } from '../lib/opencloud'
import type { DetectionResult, DuplicateGroup } from '../lib/detection'
import { saveDriveCache, loadDriveCache, clearDriveCache, type DriveCache } from '../lib/cache'
import {
  startScan as managerStartScan,
  resumeScan as managerResumeScan,
  cancelScan as managerCancelScan,
  onProgress,
  onComplete,
  onError,
  setTokenProvider,
  isScanning,
  type WorkerProgress
} from '../lib/scanManager'
import { loadCheckpoint, clearCheckpoint } from '../lib/checkpoint'
import { requestNotificationPermission, isNotificationPreferred } from '../lib/notification'
import { formatBytes, categorize } from '../lib/fileTypes'
import ProgressSection from '../components/ProgressSection.vue'
import SummaryDashboard from '../components/SummaryDashboard.vue'
import FilterBar from '../components/FilterBar.vue'
import DuplicateGroupCard from '../components/DuplicateGroupCard.vue'
import ConfirmDeleteModal, { type DeleteFileItem } from '../components/ConfirmDeleteModal.vue'
import ScanInfoSidebar from '../components/ScanInfoSidebar.vue'

const { $gettext } = useGettext()
const authStore = useAuthStore()
const messages = useMessages()

// Register the token source at module level so the worker can stay authenticated
// across token refreshes and component unmounts.
setTokenProvider(() => authStore.accessToken)

/* ── State ──────────────────────────────────────────────────────────── */
const scanning = ref(false)
const loading = ref(false)
const result = ref<DetectionResult | null>(null)
const scannedAt = ref<string | null>(null)
const progress = ref<WorkerProgress>({ phase: 0, phaseLabel: 'Discovering', progress: 0, filesCollected: 0, foldersWalked: 0 })
const error = ref<string | null>(null)
const hasCheckpoint = ref(false)
let justCleared = false

let webdavPath = ''
let unsubProgress: (() => void) | null = null
let unsubComplete: (() => void) | null = null
let unsubError: (() => void) | null = null

/* ── Filter / Sort ──────────────────────────────────────────────────── */
const searchQuery = ref('')
const filterCategory = ref('all')
const sortBy = ref('wasted')

/* ── Delete state ───────────────────────────────────────────────────── */
const deletingGroups = ref(new Set<string>())
const fileErrors = ref<Record<string, Record<string, string>>>({})
const bulkDeleting = ref(false)
const deleteModal = reactive<{
  visible: boolean
  files: DeleteFileItem[]
  deleting: boolean
  groupId: string | null
}>({ visible: false, files: [], deleting: false, groupId: null })

/* ── Computed ───────────────────────────────────────────────────────── */
const visibleGroups = computed<DuplicateGroup[]>(() => {
  if (!result.value) return []
  let groups = [...result.value.groups]

  if (filterCategory.value !== 'all') {
    groups = groups.filter((g) => categorize(g.files[0].path) === filterCategory.value)
  }
  if (searchQuery.value.trim()) {
    const q = searchQuery.value.trim().toLowerCase()
    groups = groups.filter((g) =>
      g.files.some((f) => f.path.toLowerCase().includes(q))
    )
  }

  switch (sortBy.value) {
    case 'name':
      groups.sort((a, b) => a.files[0].path.localeCompare(b.files[0].path))
      break
    case 'copies':
      groups.sort((a, b) => b.files.length - a.files.length)
      break
    case 'date':
      groups.sort((a, b) => {
        const da = Math.max(...a.files.map((f) => f.mtime))
        const db = Math.max(...b.files.map((f) => f.mtime))
        return db - da
      })
      break
    case 'wasted':
    default:
      groups.sort((a, b) => b.wastedBytes - a.wastedBytes)
      break
  }
  return groups
})

const totalDeleteableFiles = computed(() =>
  visibleGroups.value.reduce((sum, g) => sum + (g.files.length - 1), 0)
)
const totalDeleteableBytes = computed(() =>
  visibleGroups.value.reduce((sum, g) => sum + g.wastedBytes, 0)
)

/* ── Drive + client helpers ─────────────────────────────────────────── */
async function resolveDrive(): Promise<void> {
  const d = await OpenCloudClient.findPersonalDrive(() => authStore.accessToken)
  if (!d) throw new Error('No personal drive found')
  webdavPath = d.webdavPath
}

function makeCacheClient() {
  return {
    webdavPath,
    token: () => authStore.accessToken,
    fetch: (url: string, init?: RequestInit) =>
      fetch(url, {
        credentials: 'same-origin',
        ...init,
        headers: {
          Authorization: `Bearer ${authStore.accessToken}`,
          ...(init?.headers as Record<string, string> | undefined)
        }
      })
  }
}

function makeDeleteClient() {
  return new OpenCloudClient({
    token: () => authStore.accessToken,
    webdavPath
  })
}

/* ── Scan controls ──────────────────────────────────────────────────── */
async function startScan(): Promise<void> {
  scanning.value = true
  result.value = null
  error.value = null
  fileErrors.value = {}
  hasCheckpoint.value = false
  progress.value = { phase: 0, phaseLabel: 'Discovering', progress: 0, filesCollected: 0, foldersWalked: 0 }

  if (isNotificationPreferred()) requestNotificationPermission()

  try {
    await resolveDrive()
    managerStartScan(webdavPath)
  } catch (err) {
    console.error('Scan setup failed:', err)
    error.value = (err as Error).message || 'Unknown error'
    scanning.value = false
  }
}

async function resumeScan(): Promise<void> {
  const cp = await loadCheckpoint()
  if (!cp) {
    hasCheckpoint.value = false
    return
  }
  scanning.value = true
  result.value = null
  error.value = null
  hasCheckpoint.value = false
  progress.value = { phase: cp.phase, phaseLabel: 'Resuming', progress: 0, filesCollected: cp.files.length, foldersWalked: cp.walkedFolders.length }

  if (isNotificationPreferred()) requestNotificationPermission()

  try {
    await resolveDrive()
    managerResumeScan(webdavPath)
  } catch (err) {
    console.error('Resume failed:', err)
    error.value = (err as Error).message || 'Failed to resume'
    scanning.value = false
  }
}

function cancelScan(): void {
  managerCancelScan()
  scanning.value = false
  hasCheckpoint.value = false
}

function discardCheckpoint(): void {
  hasCheckpoint.value = false
  clearCheckpoint().catch(() => {})
}

/* ── Worker message handling ────────────────────────────────────────── */
function handleProgress(p: WorkerProgress): void {
  progress.value = p
}

function handleComplete(r: DetectionResult): void {
  result.value = r
  scannedAt.value = new Date().toISOString()
  scanning.value = false
  hasCheckpoint.value = false

  if (r.duplicateFiles > 0) {
    messages.showMessage({
      title: `${$gettext('Found')} ${r.duplicateFiles} ${r.duplicateFiles === 1 ? $gettext('duplicate') : $gettext('duplicates')} · ${formatBytes(r.wastedBytes)} ${$gettext('recoverable')}`,
      status: 'success',
    })
  } else {
    messages.showMessage({
      title: $gettext('Scan complete — no duplicates found'),
      status: 'success',
    })
  }
}

function handleError(message: string): void {
  if (message === 'cancelled') {
    scanning.value = false
  } else {
    error.value = message
    scanning.value = false
  }
}

/* ── Drive cache ────────────────────────────────────────────────────── */
async function loadFromCache(): Promise<void> {
  if (scanning.value) return
  if (justCleared) {
    justCleared = false
    return
  }
  loading.value = true
  try {
    await resolveDrive()
    const cached = await loadDriveCache(makeCacheClient())
    if (cached) {
      result.value = {
        groups: cached.groups,
        totalFiles: cached.totalFiles,
        duplicateFiles: cached.groups.reduce((n, g) => n + (g.files.length - 1), 0),
        wastedBytes: cached.groups.reduce((n, g) => n + g.wastedBytes, 0),
        scannedAt: cached.savedAt
      }
      scannedAt.value = new Date(cached.savedAt).toISOString()
    }
  } catch (err) {
    console.warn('Failed to load cached scan:', err)
  } finally {
    loading.value = false
  }
}

async function persistResult(): Promise<void> {
  if (!result.value || !webdavPath) return
  const cache: DriveCache = {
    savedAt: Date.now(),
    drivePath: webdavPath,
    totalFiles: result.value.totalFiles,
    groups: result.value.groups
  }
  await saveDriveCache(makeCacheClient(), cache)
}

async function clearCache(): Promise<void> {
  justCleared = true
  result.value = null
  scannedAt.value = null
  fileErrors.value = {}
  hasCheckpoint.value = false
  messages.showMessage({ title: $gettext('Cache cleared'), status: 'success' })
  if (webdavPath) clearDriveCache(makeCacheClient()).catch(() => {})
  clearCheckpoint().catch(() => {})
}

/* ── Lifecycle ──────────────────────────────────────────────────────── */
onMounted(async () => {
  unsubProgress = onProgress(handleProgress)
  unsubComplete = onComplete(handleComplete)
  unsubError = onError(handleError)

  // If the worker is already scanning (user navigated away and came back),
  // attach to the live scan instead of offering a resume.
  if (isScanning()) {
    scanning.value = true
    loadFromCache()
    return
  }

  const cp = await loadCheckpoint()
  if (cp && cp.phase !== 3) hasCheckpoint.value = true

  loadFromCache()
})

watch(
  () => authStore.accessToken,
  (token) => {
    if (token) loadFromCache()
  }
)

onUnmounted(() => {
  // The worker keeps running at module level; only detach our listeners.
  unsubProgress?.()
  unsubComplete?.()
  unsubError?.()
  unsubProgress = unsubComplete = unsubError = null
})

/* ── Delete logic ───────────────────────────────────────────────────── */
function handleRequestDelete(groupId: string, paths: string[]): void {
  if (!result.value) return
  const group = result.value.groups.find((g) => g.id === groupId)
  if (!group) return

  const files: DeleteFileItem[] = group.files
    .filter((f) => paths.includes(f.path))
    .map((f) => ({
      name: f.path.split('/').pop() ?? f.path,
      path: f.path,
      size: f.size
    }))

  deleteModal.files = files
  deleteModal.groupId = groupId
  deleteModal.visible = true
  deleteModal.deleting = false
}

async function confirmDelete(): Promise<void> {
  if (!deleteModal.groupId) return
  if (deleteModal.groupId === '__bulk__') {
    await executeBulkDelete()
    return
  }

  const client = makeDeleteClient()
  deleteModal.deleting = true
  deletingGroups.value.add(deleteModal.groupId)

  const groupId = deleteModal.groupId
  const paths = deleteModal.files.map((f) => f.path)
  const errors: Record<string, string> = {}

  for (const path of paths) {
    try {
      await client.deleteFile(path)
    } catch (err) {
      errors[path] = (err as Error).message
    }
  }

  if (Object.keys(errors).length > 0) {
    fileErrors.value[groupId] = { ...(fileErrors.value[groupId] ?? {}), ...errors }
  }

  if (result.value) {
    const group = result.value.groups.find((g) => g.id === groupId)
    if (group) {
      const deletedSet = new Set(paths)
      const remaining = group.files.filter((f) => !deletedSet.has(f.path))
      if (remaining.length < 2) {
        result.value.groups = result.value.groups.filter((g) => g.id !== groupId)
      } else {
        group.files = remaining
        group.wastedBytes = group.size * (remaining.length - 1)
      }
      result.value.duplicateFiles = result.value.groups.reduce((n, g) => n + (g.files.length - 1), 0)
      result.value.wastedBytes = result.value.groups.reduce((n, g) => n + g.wastedBytes, 0)
    }
  }

  await persistResult()
  deletingGroups.value.delete(groupId)
  deleteModal.visible = false
  deleteModal.deleting = false

  const successCount = paths.length - Object.keys(errors).length
  if (successCount > 0) {
    const freed = deleteModal.files.filter((f) => !errors[f.path]).reduce((s, f) => s + f.size, 0)
    messages.showMessage({ title: `${$gettext('Deleted')} ${successCount} ${successCount === 1 ? $gettext('file') : $gettext('files')} · ${formatBytes(freed)} ${$gettext('freed')}`, status: 'success' })
  }
  if (Object.keys(errors).length > 0) {
    messages.showMessage({ title: `${Object.keys(errors).length} ${$gettext('file(s) failed to delete')}`, status: 'danger' })
  }
}

function deleteAllKeepsOldest(): void {
  if (!result.value) return
  const allFiles: DeleteFileItem[] = []
  for (const group of result.value.groups) {
    const sorted = [...group.files].sort((a, b) => a.mtime - b.mtime)
    for (const file of sorted.slice(1)) {
      allFiles.push({ name: file.path.split('/').pop() ?? file.path, path: file.path, size: file.size })
    }
  }
  if (allFiles.length === 0) return
  deleteModal.files = allFiles
  deleteModal.groupId = '__bulk__'
  deleteModal.visible = true
  deleteModal.deleting = false
}

async function executeBulkDelete(): Promise<void> {
  if (!webdavPath) return
  const client = makeDeleteClient()
  bulkDeleting.value = true
  deleteModal.deleting = true

  let totalDeleted = 0
  let totalFreed = 0
  let totalErrors = 0
  for (const file of deleteModal.files) {
    try {
      await client.deleteFile(file.path)
      totalDeleted++
      totalFreed += file.size
    } catch {
      totalErrors++
    }
  }

  if (result.value) {
    result.value.groups = []
    result.value.duplicateFiles = 0
    result.value.wastedBytes = 0
  }
  await persistResult()

  bulkDeleting.value = false
  deleteModal.visible = false
  deleteModal.deleting = false

  if (totalDeleted > 0) {
    messages.showMessage({ title: `${$gettext('Deleted')} ${totalDeleted} ${totalDeleted === 1 ? $gettext('file') : $gettext('files')} · ${formatBytes(totalFreed)} ${$gettext('freed')}`, status: 'success' })
  }
  if (totalErrors > 0) {
    messages.showMessage({ title: `${totalErrors} ${$gettext('file(s) failed to delete')}`, status: 'danger' })
  }
}
</script>

<style scoped>
.duplicates-view {
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
  color-scheme: light;
}
[data-color-scheme='dark'] .duplicates-view {
  color-scheme: dark;
}
.duplicates-content {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  overflow-x: hidden;
}

.page-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 1.5rem;
}
.page-header h1 {
  font-size: 1.5rem;
  margin: 0;
  color: var(--oc-role-on-surface, #191c1d);
}

.btn-spinner {
  width: 1em;
  height: 1em;
}

.resume-banner {
  margin-bottom: 1rem;
}
.resume-actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.error-banner {
  margin-bottom: 1rem;
}

.no-duplicates { text-align: center; padding: 3rem 2rem; }
.no-dup-icon { margin-bottom: 1rem; color: var(--oc-role-primary, #5b21b6); }
.no-duplicates h3 {
  font-size: 1.25rem;
  color: var(--oc-role-on-surface, #191c1d);
  margin: 0 0 0.5rem;
}
.no-duplicates p {
  color: var(--oc-role-on-surface-variant, #40484c);
  margin: 0 0 1.5rem;
}

.bulk-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.75rem 1rem;
  margin-bottom: 0.75rem;
  background: color-mix(in srgb, #f59e0b 12%, var(--oc-role-surface, #fff));
  border: 1px solid color-mix(in srgb, #f59e0b 40%, transparent);
  border-radius: 0.5rem;
  flex-wrap: wrap;
}
.bulk-summary { font-size: 0.8125rem; color: var(--oc-role-on-surface, #191c1d); }
.bulk-summary strong { color: var(--oc-role-on-surface, #191c1d); }

.groups-list { margin-top: 0.5rem; }

.loading-state {
  text-align: center;
  padding: 3rem 2rem;
  color: var(--oc-role-on-surface-variant, #40484c);
}
.loading-state p {
  margin-top: 0.75rem;
  font-size: 0.875rem;
}

.empty-state { text-align: center; padding: 4rem 2rem; }
.empty-icon { margin-bottom: 1.25rem; color: var(--oc-role-primary, #5b21b6); }
.empty-state h3 {
  font-size: 1.375rem;
  color: var(--oc-role-on-surface, #191c1d);
  margin: 0 0 0.5rem;
}
.empty-state p {
  color: var(--oc-role-on-surface-variant, #40484c);
  margin: 0 0 0.5rem;
  font-size: 0.9375rem;
}
.empty-hint {
  font-size: 0.8125rem;
  color: var(--oc-role-outline, #70787c);
  margin-bottom: 1.5rem !important;
}

@media (max-width: 640px) {
  .duplicates-view {
    flex-direction: column;
    height: 100dvh;
    overflow: hidden;
  }
  .duplicates-content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
  }
  :deep(.scan-sidebar) {
    width: 100%;
    border-right: none;
    border-bottom: 1px solid color-mix(in srgb, var(--oc-role-outline, #70787c) 15%, transparent);
    max-height: 10rem;
    overflow-y: auto;
  }
  .page-header { flex-wrap: wrap; gap: 0.75rem; }
  .page-header h1 { font-size: 1.25rem; }
  .resume-banner { flex-wrap: wrap; }
  .resume-actions { flex: 1 1 100%; margin-top: 0.25rem; justify-content: flex-end; }
  .bulk-bar { flex-direction: column; align-items: stretch; }
  .bulk-bar :deep(.oc-button) { width: 100%; justify-content: center; }
  .empty-state, .no-duplicates { padding: 2.5rem 1rem; }
}
</style>
