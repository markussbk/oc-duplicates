/// <reference lib="webworker" />
/**
 * Scan worker. Runs the whole pipeline off the main thread so the UI stays
 * responsive and the scan survives component unmounts (the manager keeps a
 * module-level reference to this worker).
 *
 * Pipeline:
 *   0  Discovering  – collect every file's size + server SHA1 checksum
 *                     (resumable PROPFIND walk, IndexedDB checkpoint)
 *   1  Grouping     – group by size (cheap elimination)
 *   2  Matching     – confirm duplicates by SHA1 (no download)
 *   3  Verifying    – client-side BLAKE3 sampling for the rare files that
 *                     lack a server SHA1
 *
 * The worker is self-sufficient: it owns its IndexedDB checkpoint and writes
 * the drive cache itself, so a scan keeps its state even if the tab closes.
 */
import { OpenCloudClient } from './opencloud'
import {
  saveCheckpoint,
  loadCheckpoint,
  clearCheckpoint,
  type ScanCheckpoint,
  type CollectedFile
} from './checkpoint'
import { detectByChecksum, groupVerified, buildResult, type VerifiedFile, type DuplicateGroup } from './detection'
import { sampleHash, fullHash, SAMPLE_SIZE } from './hash'
import { saveDriveCache, type DriveCache } from './cache'

/* ------------------------------------------------------------------ *
 * Message contracts
 * ------------------------------------------------------------------ */

interface ScanCommand {
  type: 'scan'
  token: string
  drivePath: string
  resume?: boolean
}
interface CancelCommand {
  type: 'cancel'
}
interface TokenReply {
  type: 'token'
  token: string
}
type InMessage = ScanCommand | CancelCommand | TokenReply

interface ProgressMessage {
  type: 'progress'
  phase: number
  phaseLabel: string
  /** 0..1 */
  progress: number
  filesCollected: number
  foldersWalked: number
  detail?: string
}
interface CompleteMessage {
  type: 'complete'
  result: import('./detection').DetectionResult
}
interface ErrorMessage {
  type: 'error'
  message: string
}
type OutMessage = ProgressMessage | CompleteMessage | ErrorMessage

const PHASE_LABELS = ['Discovering', 'Grouping', 'Matching', 'Verifying']
const CHECKPOINT_INTERVAL = 200 // files between checkpoint writes
const VERIFY_CONCURRENCY = 5
const SMALL_FILE = 256 * 1024 // <= this is hashed in full

/* ------------------------------------------------------------------ *
 * State
 * ------------------------------------------------------------------ */

let currentToken = ''
let abortController: AbortController | null = null
let running = false
let tokenTimer: ReturnType<typeof setInterval> | null = null
let tokenResolve: (() => void) | null = null

function post(msg: OutMessage) {
  ;(self as unknown as Worker).postMessage(msg)
}

/** Ask the main thread for a fresh token (it owns authStore). */
function requestToken() {
  ;(self as unknown as Worker).postMessage({ type: 'token-request' })
}

/**
 * Request a fresh token and wait until it arrives (or 10 s timeout).
 * Used to recover from a 401 mid-scan without spamming every folder.
 */
function requestTokenAndWait(): Promise<void> {
  return new Promise((resolve) => {
    tokenResolve = resolve
    ;(self as unknown as Worker).postMessage({ type: 'token-request' })
    setTimeout(() => {
      if (tokenResolve) {
        tokenResolve = null
        resolve()
      }
    }, 10_000)
  })
}

self.addEventListener('message', (e: MessageEvent<InMessage>) => {
  const msg = e.data
  if (msg.type === 'token') {
    currentToken = msg.token
    if (tokenResolve) {
      const resolve = tokenResolve
      tokenResolve = null
      resolve()
    }
    return
  }
  if (msg.type === 'scan') {
    void startScan(msg)
    return
  }
  if (msg.type === 'cancel') {
    void cancelScan()
  }
})

// Grab an initial token and keep it fresh while a scan runs.
requestToken()

/* ------------------------------------------------------------------ *
 * Scan orchestration
 * ------------------------------------------------------------------ */

async function startScan(cmd: ScanCommand) {
  if (running) return
  running = true
  currentToken = cmd.token
  abortController = new AbortController()

  const client = new OpenCloudClient({
    token: () => currentToken,
    webdavPath: cmd.drivePath
  })

  // Keep the token fresh for long scans.
  tokenTimer = setInterval(requestToken, 30_000)

  try {
    /* ---- resolve resume state ---- */
    let checkpoint: ScanCheckpoint | null = null
    if (cmd.resume) {
      const loaded = await loadCheckpoint()
      if (loaded && loaded.drivePath === cmd.drivePath) checkpoint = loaded
    }

    const walked = new Set(checkpoint?.walkedFolders ?? [])
    const pending: string[] = checkpoint?.pendingFolders ?? ['']
    const files: CollectedFile[] = checkpoint?.files ?? []

    /* ---- Phase 0: Discovering ---- */
    postProgress(0, 0, files.length, walked.size, pending.length)

    // Robust path (and the path for resuming): resumable PROPFIND walk.
    // `walkFiles` mutates `walked` (completed folders) in place; `pending` is
    // the live queue. We throttle progress posts to keep messaging light.
    let sinceCheckpoint = 0
    let lastPost = 0
    await client.walkFiles({
      onFile: (f) => {
        if (f.size === 0) return
        files.push(collect(f))
        sinceCheckpoint++
        if (sinceCheckpoint >= CHECKPOINT_INTERVAL) {
          sinceCheckpoint = 0
          void persistCheckpoint(cmd.drivePath, 0, walked, pending, files)
        }
        const now = Date.now()
        if (now - lastPost > 150) {
          lastPost = now
          postProgress(0, walkFraction(walked, pending), files.length, walked.size, pending.length)
        }
      },
      walked,
      pending,
      signal: abortController.signal,
      on401: () => requestTokenAndWait()
    })
    // Final progress tick so the UI reaches 100% of the discovery phase.
    postProgress(0, 1, files.length, walked.size, 0)

    if (abortController.signal.aborted) throw new Error('aborted')

    /* ---- Phase 1: Grouping (by size) ---- */
    postProgress(1, 0.5, files.length, walked.size, 0)
    // Grouping is done inside detectByChecksum (tier 1). Nothing to await.

    /* ---- Phase 2: Matching (by checksum) ---- */
    postProgress(2, 0.5, files.length, walked.size, 0)
    const { groups, toVerify } = detectByChecksum(files)

    /* ---- Phase 3: Verifying (sampling fallback) ---- */
    let verifiedGroups: DuplicateGroup[] = []
    if (toVerify.length > 0) {
      postProgress(3, 0, files.length, walked.size, 0, `Checking ${toVerify.length} files without a server checksum`)
      const verified: VerifiedFile[] = []
      let done = 0
      await runConcurrent(toVerify, VERIFY_CONCURRENCY, async (file) => {
        const v = await verifyFile(client, file)
        verified.push(v)
        done++
        postProgress(3, done / toVerify.length, files.length, walked.size, 0)
      })
      verifiedGroups = groupVerified(verified)
    }

    const allGroups = [...groups, ...verifiedGroups].sort(
      (a, b) => b.wastedBytes - a.wastedBytes
    )
    const result = buildResult(allGroups, files.length)

    // Persist results to the drive cache (best-effort) and clear the checkpoint.
    const cache: DriveCache = {
      savedAt: Date.now(),
      drivePath: cmd.drivePath,
      totalFiles: files.length,
      groups: allGroups
    }
    await saveDriveCache(
      {
        webdavPath: cmd.drivePath,
        token: () => currentToken,
        fetch: (u, i) =>
          fetch(u, {
            credentials: 'same-origin',
            ...i,
            headers: {
              Authorization: `Bearer ${currentToken}`,
              ...(i?.headers as Record<string, string> | undefined)
            }
          })
      },
      cache
    )
    await clearCheckpoint()

    post({ type: 'complete', result })
  } catch (err) {
    if (abortController?.signal.aborted) {
      // Cancelled: clear the checkpoint so it won't offer to resume.
      await clearCheckpoint()
      post({ type: 'error', message: 'cancelled' })
    } else {
      post({ type: 'error', message: err instanceof Error ? err.message : String(err) })
    }
  } finally {
    running = false
    if (tokenTimer) clearInterval(tokenTimer)
    tokenTimer = null
  }
}

async function cancelScan() {
  abortController?.abort()
}

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

function collect(f: import('./opencloud').WebDAVFile): CollectedFile {
  return {
    path: f.path,
    size: f.size,
    mtime: f.mtime,
    id: f.fileid,
    checksums: f.checksums
  }
}

/** Rough progress fraction for the walk: walked vs (walked + queued). */
function walkFraction(walked: Set<string>, pending: string[]): number {
  const done = walked.size
  const total = done + pending.length
  if (total === 0) return 1
  return Math.min(1, done / total)
}

async function persistCheckpoint(
  drivePath: string,
  phase: number,
  walked: Set<string>,
  pending: string[],
  files: CollectedFile[]
): Promise<void> {
  const cp: ScanCheckpoint = {
    savedAt: Date.now(),
    drivePath,
    phase,
    walkedFolders: Array.from(walked),
    pendingFolders: pending,
    files,
    totalFiles: files.length
  }
  await saveCheckpoint(cp)
}

/** Verify a single checksum-less file by sampling (or full hash if small). */
async function verifyFile(
  client: OpenCloudClient,
  file: CollectedFile
): Promise<VerifiedFile> {
  if (file.size <= SMALL_FILE) {
    const data = await client.fetchFull(file.path)
    return { file, hash: fullHash(data), kind: 'full' }
  }
  const head = await client.fetchRange(file.path, 0, SAMPLE_SIZE - 1)
  const midStart = Math.max(0, Math.floor(file.size / 2) - Math.floor(SAMPLE_SIZE / 2))
  const middle = await client.fetchRange(file.path, midStart, midStart + SAMPLE_SIZE - 1)
  const tailStart = Math.max(SAMPLE_SIZE, file.size - SAMPLE_SIZE)
  const tail = await client.fetchRange(file.path, tailStart, file.size - 1)
  return { file, hash: sampleHash(head, middle, tail), kind: 'sample' }
}

/** Run an async mapper over items with a bounded concurrency. */
async function runConcurrent<T>(
  items: T[],
  concurrency: number,
  fn: (item: T, index: number) => Promise<void>
): Promise<void> {
  let next = 0
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (next < items.length) {
        const i = next++
        await fn(items[i], i)
      }
    }
  )
  await Promise.all(workers)
}

function postProgress(
  phase: number,
  progress: number,
  filesCollected: number,
  foldersWalked: number,
  queueLength: number,
  detail?: string
) {
  post({
    type: 'progress',
    phase,
    phaseLabel: PHASE_LABELS[phase] ?? 'Working',
    progress: Math.min(1, Math.max(0, progress)),
    filesCollected,
    foldersWalked,
    detail
  })
}
