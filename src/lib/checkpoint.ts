/**
 * IndexedDB checkpointing so a scan can survive a closed tab / browser.
 *
 * The worker periodically persists its progress (which folders have been
 * walked, which files have been collected, current phase, etc.) to a single
 * record. On startup, if a checkpoint exists, the scan resumes from where it
 * left off instead of starting over.
 *
 * Uses a 5s operation timeout so a locked / unavailable DB never hangs the
 * scan; persistence is best-effort and a failure only means "can't resume".
 */

const DB_NAME = 'oc-duplicates'
const DB_VERSION = 1
const STORE = 'checkpoints'
const KEY = 'active-scan'

import type { ChecksumMap } from './checksum'

/** Shape of a persisted scan checkpoint. */
export interface ScanCheckpoint {
  /** epoch ms when the checkpoint was written */
  savedAt: number
  /** target drive webdav path the scan is for */
  drivePath: string
  /** current pipeline phase index (0..3) */
  phase: number
  /** folders already fully walked (to skip on resume) */
  walkedFolders: string[]
  /** folders queued but not yet walked */
  pendingFolders: string[]
  /** files collected so far (path, size, mtime, checksums) */
  files: CollectedFile[]
  /** total files seen (for progress) */
  totalFiles: number
}

/** A file collected during the discovery phase. */
export interface CollectedFile {
  path: string
  size: number
  mtime: number
  /** server resource id (oc:fileid), used for file highlighting in the UI */
  id: string | null
  checksums: ChecksumMap
}

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

function withTimeout<T>(p: Promise<T>, ms = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('checkpoint timeout')), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      }
    )
  })
}

/** Save a checkpoint. Best-effort: resolves false on failure. */
export async function saveCheckpoint(cp: ScanCheckpoint): Promise<boolean> {
  try {
    const db = await withTimeout(openDB())
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(cp, KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    return true
  } catch {
    return false
  }
}

/** Load the active checkpoint, or null if none / on failure. */
export async function loadCheckpoint(): Promise<ScanCheckpoint | null> {
  try {
    const db = await withTimeout(openDB())
    return await new Promise<ScanCheckpoint | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get(KEY)
      req.onsuccess = () => resolve((req.result as ScanCheckpoint) ?? null)
      req.onerror = () => reject(req.error)
    })
  } catch {
    return null
  }
}

/** Clear the active checkpoint (e.g. after a scan completes). */
export async function clearCheckpoint(): Promise<void> {
  try {
    const db = await withTimeout(openDB())
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).delete(KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  } catch {
    // ignore
  }
}
