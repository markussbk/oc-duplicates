/**
 * Module-level scan manager.
 *
 * Keeps a single Web Worker alive at module scope so an in-flight scan survives
 * Vue component unmounts and route changes. The view registers listeners for
 * progress / completion; the manager also answers the worker's token requests
 * by pulling the current access token from the OpenCloud auth store.
 *
 * Because the worker itself owns its IndexedDB checkpoint and drive cache, a
 * scan also survives a full tab close: re-opening the addon offers to resume.
 */
import ScanWorker from './scanWorker?worker'
import { showInPageToast, notifyBrowser, formatBytesForNotification } from './notification'

type ProgressHandler = (p: WorkerProgress) => void
type CompleteHandler = (r: import('./detection').DetectionResult) => void
type ErrorHandler = (message: string) => void

export interface WorkerProgress {
  phase: number
  phaseLabel: string
  progress: number
  filesCollected: number
  foldersWalked: number
  detail?: string
}

type WorkerMessage =
  | { type: 'progress'; phase: number; phaseLabel: string; progress: number; filesCollected: number; foldersWalked: number; detail?: string }
  | { type: 'complete'; result: import('./detection').DetectionResult }
  | { type: 'error'; message: string }
  | { type: 'token-request' }

let worker: Worker | null = null
let progressHandlers = new Set<ProgressHandler>()
let completeHandlers = new Set<CompleteHandler>()
let errorHandlers = new Set<ErrorHandler>()
let scanning = false

/** Provide the current access token. The view injects this at startup. */
let tokenProvider: () => string = () => ''

/** Inject a function that returns the current OpenCloud access token. */
export function setTokenProvider(fn: () => string) {
  tokenProvider = fn
}

function getWorker(): Worker {
  if (worker) return worker
  worker = new ScanWorker()
  worker.addEventListener('message', (e: MessageEvent<WorkerMessage>) => {
    const msg = e.data
    if (msg.type === 'token-request') {
      // Answer with the freshest token we have.
      worker?.postMessage({ type: 'token', token: tokenProvider() })
      return
    }
    if (msg.type === 'progress') {
      const p: WorkerProgress = {
        phase: msg.phase,
        phaseLabel: msg.phaseLabel,
        progress: msg.progress,
        filesCollected: msg.filesCollected,
        foldersWalked: msg.foldersWalked,
        detail: msg.detail
      }
      progressHandlers.forEach((h) => h(p))
      return
    }
    if (msg.type === 'complete') {
      scanning = false
      if (completeHandlers.size > 0) {
        // View is mounted — let it handle the UI update.
        completeHandlers.forEach((h) => h(msg.result))
      } else {
        // View is unmounted (user navigated away) — show in-page toast.
        const r = msg.result
        const sizeStr = formatBytesForNotification(r.wastedBytes)
        const message = r.duplicateFiles > 0
          ? `Found ${r.duplicateFiles} duplicate${r.duplicateFiles === 1 ? '' : 's'} · ${sizeStr} recoverable`
          : 'Scan complete — no duplicates found'
        showInPageToast(message)
        if (document.visibilityState !== 'visible') {
          notifyBrowser('Duplicate scan complete', message)
        }
      }
      return
    }
    if (msg.type === 'error') {
      if (msg.message !== 'cancelled') scanning = false
      if (errorHandlers.size > 0) {
        errorHandlers.forEach((h) => h(msg.message))
      } else if (msg.message !== 'cancelled') {
        // View is unmounted and it's a real error (not a cancel) — notify.
        showInPageToast(`Scan failed: ${msg.message}`)
        if (document.visibilityState !== 'visible') {
          notifyBrowser('Duplicate scan failed', msg.message)
        }
      }
    }
  })
  return worker
}

/** Start a fresh scan of the given drive. */
export function startScan(drivePath: string) {
  scanning = true
  getWorker().postMessage({
    type: 'scan',
    token: tokenProvider(),
    drivePath,
    resume: false
  })
}

/** Resume a previously interrupted scan (reads the IndexedDB checkpoint). */
export function resumeScan(drivePath: string) {
  scanning = true
  getWorker().postMessage({
    type: 'scan',
    token: tokenProvider(),
    drivePath,
    resume: true
  })
}

/** Cancel the in-flight scan (checkpoint is cleared). */
export function cancelScan() {
  scanning = false
  getWorker().postMessage({ type: 'cancel' })
}

/** Whether a scan is currently in progress (worker is alive and working). */
export function isScanning(): boolean {
  return scanning
}

export function onProgress(h: ProgressHandler) {
  progressHandlers.add(h)
  return () => progressHandlers.delete(h)
}
export function onComplete(h: CompleteHandler) {
  completeHandlers.add(h)
  return () => completeHandlers.delete(h)
}
export function onError(h: ErrorHandler) {
  errorHandlers.add(h)
  return () => errorHandlers.delete(h)
}
