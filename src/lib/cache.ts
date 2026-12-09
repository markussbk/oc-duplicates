/**
 * Drive-side scan cache.
 *
 * Persists the result of a scan to a hidden folder in the user's drive
 * (`/.oc-duplicates/scan-cache.json`) so that:
 *  - a fresh device / browser can pick up the last known results, and
 *  - re-opening the addon shows recent results instantly without re-scanning.
 *
 * All operations are best-effort: folder creation tries MKCOL then a
 * zero-byte PUT, and any failure is swallowed so the cache never blocks a scan.
 */
import type { DuplicateGroup } from './detection'

const CACHE_FOLDER = '.oc-duplicates'
const CACHE_FILE = 'scan-cache.json'

export interface DriveCache {
  /** epoch ms of when the cache was written */
  savedAt: number
  /** drive webdav path the cache belongs to */
  drivePath: string
  /** total files scanned */
  totalFiles: number
  /** duplicate groups found */
  groups: DuplicateGroup[]
}

interface WebDAVLike {
  webdavPath: string
  token: () => string
  fetch: (url: string, init?: RequestInit) => Promise<Response>
}

function joinBase(client: WebDAVLike): string {
  return `${client.webdavPath}/${CACHE_FOLDER}`
}

/**
 * Ensure the hidden cache folder exists. Best-effort: checks with HEAD first,
 * then tries MKCOL, then a zero-byte PUT. Any failure is swallowed — the
 * cache is a nice-to-have, not a blocker.
 */
async function ensureFolder(client: WebDAVLike): Promise<void> {
  const url = `${client.webdavPath}/${CACHE_FOLDER}`

  // Fast path: folder already exists → no creation needed.
  try {
    const head = await client.fetch(url, { method: 'HEAD' })
    if (head.status < 400) return
  } catch { /* fall through to creation */ }

  // MKCOL (standard WebDAV).
  try {
    const res = await client.fetch(url, { method: 'MKCOL' })
    if (res.ok) return
  } catch { /* ignore */ }

  // Fallback: a zero-byte PUT may create the collection on servers where
  // MKCOL is not available.
  try {
    const res = await client.fetch(url, { method: 'PUT', body: '' })
    if (res.ok) return
  } catch { /* ignore */ }
  // If both fail, the subsequent file PUT will 409 and saveDriveCache
  // returns false — the scan result is simply not cached on the drive.
}

/** Write the cache to the drive. Best-effort. */
export async function saveDriveCache(
  client: WebDAVLike,
  cache: DriveCache
): Promise<boolean> {
  try {
    await ensureFolder(client)
    const url = `${joinBase(client)}/${CACHE_FILE}`
    const res = await client.fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cache)
    })
    return res.ok
  } catch {
    return false
  }
}

/** Read the cache from the drive, or null if absent / invalid. */
export async function loadDriveCache(
  client: WebDAVLike
): Promise<DriveCache | null> {
  try {
    const url = `${joinBase(client)}/${CACHE_FILE}?t=${Date.now()}`
    const res = await client.fetch(url, { method: 'GET' })
    if (!res.ok) return null
    const text = await res.text()
    const parsed = JSON.parse(text) as DriveCache
    // Basic validation.
    if (
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.totalFiles !== 'number' ||
      !Array.isArray(parsed.groups)
    ) {
      return null
    }
    return parsed
  } catch {
    return null
  }
}

/** Delete the cache from the drive. Best-effort. */
export async function clearDriveCache(client: WebDAVLike): Promise<void> {
  try {
    const url = `${joinBase(client)}/${CACHE_FILE}`
    await client.fetch(url, { method: 'DELETE' })
  } catch {
    // ignore
  }
}
