/**
 * OpenCloud client for the duplicate finder.
 *
 * Every PROPFIND requests the `oc:checksums` property, so a single discovery
 * pass collects size AND server-side SHA1 checksums. The PROPFIND walk is
 * resumable (folder-level) and the only discovery mechanism — OCIS has no
 * WebDAV REPORT search endpoint.
 *
 * Auth: same-origin Bearer token (the addon runs inside OpenCloud and reuses
 * `authStore.accessToken`). All requests use `credentials: 'same-origin'`.
 */

import { XMLParser } from 'fast-xml-parser'
import { mergeChecksums, type ChecksumMap } from './checksum'

/** A file (or folder) as returned by a WebDAV property query. */
export interface WebDAVFile {
  /** path relative to the drive root, e.g. "Photos/vacation.jpg" */
  path: string
  /** true for folders (collections) */
  isCollection: boolean
  /** content length in bytes (0 for folders) */
  size: number
  /** last-modified epoch ms */
  mtime: number
  /** server file id, if exposed */
  fileid: string | null
  /** parsed server-side checksums */
  checksums: ChecksumMap
}

export interface DriveInfo {
  id: string
  name: string
  driveType: string
  /** absolute WebDAV url, e.g. https://host/remote.php/dav/files/user */
  webDavUrl: string
  /** path portion used as the webdav base, e.g. /remote.php/dav/files/user */
  webdavPath: string
}

/**
 * OpenCloud client. Construct with a function that returns the current access
 * token so long-running scans can pick up token refreshes.
 */
export class OpenCloudClient {
  private origin: string
  private tokenFn: () => string
  private webdavPath: string

  constructor(opts: { token: () => string; webdavPath: string }) {
    this.tokenFn = opts.token
    this.webdavPath = opts.webdavPath.replace(/\/+$/, '')
    this.origin = typeof location !== 'undefined' ? location.origin : ''
  }

  get webdavBase(): string {
    return this.origin + this.webdavPath
  }

  private authHeaders(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.tokenFn()}`, ...extra }
  }

  private async request(
    url: string,
    init: RequestInit = {}
  ): Promise<Response> {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...init,
      headers: { ...this.authHeaders(), ...(init.headers as Record<string, string> | undefined) }
    })
    return res
  }

  /**
   * Discover the user's personal drive via the Graph API.
   *
   * Static: it only needs an access-token source, not a webdavPath (which is
   * precisely what it discovers). Returns null if no personal drive is found.
   */
  static async findPersonalDrive(token: () => string): Promise<DriveInfo | null> {
    const origin = typeof location !== 'undefined' ? location.origin : ''
    const res = await fetch(`${origin}/graph/v1.0/me/drives`, {
      credentials: 'same-origin',
      headers: { Authorization: `Bearer ${token()}` }
    })
    if (!res.ok) throw new Error(`Graph drives failed: ${res.status}`)
    const data = await res.json()
    const drives: any[] = data.value ?? []
    const personal = drives.find((d) => d.driveType === 'personal') ?? drives[0]
    if (!personal) return null

    const webDavUrl: string = personal.root?.webDavUrl ?? ''
    let webdavPath = ''
    try {
      webdavPath = new URL(webDavUrl).pathname
    } catch {
      webdavPath = webDavUrl
    }
    return {
      id: personal.id,
      name: personal.name ?? 'Personal',
      driveType: personal.driveType ?? 'personal',
      webDavUrl,
      webdavPath
    }
  }

  /**
   * PROPFIND Depth 1 on a folder, returning its direct children with size,
   * mtime, fileid and checksums.
   */
  async listFolder(path: string): Promise<WebDAVFile[]> {
    const url = path ? `${this.webdavBase}/${path}` : this.webdavBase
    const body = `<?xml version="1.0" encoding="UTF-8"?>
<d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns">
  <d:prop>
    <d:resourcetype/>
    <d:getcontentlength/>
    <d:getlastmodified/>
    <oc:fileid/>
    <oc:checksums/>
  </d:prop>
  <d:depth>1</d:depth>
</d:propfind>`

    const res = await this.request(url, {
      method: 'PROPFIND',
      headers: { 'Content-Type': 'application/xml' },
      body
    })
    if (!res.ok) throw new Error(`PROPFIND failed: ${res.status} ${url}`)
    const xml = await res.text()
    return parseMultistatus(xml, this.webdavBase, path)
  }

  /**
   * Breadth-first walk of the whole drive, collecting every file with its
   * size, mtime and checksums. Resumable: accepts the set of folders already
   * walked and a starting queue of pending folders.
   *
   * @param onFile - called for each file collected (for progress + checkpoint)
   * @param walked - folders already completed (skipped on resume)
   * @param pending - folders to start from (defaults to root)
   * @param signal - AbortSignal to cancel the walk
   * @param on401 - called when a 401 is detected; should refresh the token
   *                and resolve when the new token is in place. The folder is
   *                then retried once.
   */
  async walkFiles(opts: {
    onFile: (f: WebDAVFile) => void
    walked?: Set<string>
    pending?: string[]
    signal?: AbortSignal
    on401?: () => Promise<void>
  }): Promise<void> {
    const { onFile, signal, on401 } = opts
    const walked = opts.walked ?? new Set<string>()
    const queue: string[] = opts.pending ?? ['']

    while (queue.length > 0) {
      if (signal?.aborted) throw new Error('aborted')
      const folder = queue.shift()!
      if (walked.has(folder)) continue

      let entries: WebDAVFile[]
      try {
        entries = await this.listFolder(folder)
      } catch (e) {
        // 401 = token expired: refresh and retry this folder once.
        if (on401 && e instanceof Error && e.message.includes('401')) {
          console.info(`[oc-duplicates] Token expired — refreshing, then retrying "${folder}"`)
          await on401()
          try {
            entries = await this.listFolder(folder)
          } catch {
            // Still failing after token refresh — skip this folder.
            continue
          }
        } else {
          // Non-401 failure: log and skip (transient network issues, etc.)
          console.warn(`[oc-duplicates] PROPFIND failed for "${folder}":`, e)
          continue
        }
      }

      for (const entry of entries) {
        if (entry.isCollection) {
          queue.push(entry.path)
        } else {
          onFile(entry)
        }
      }
      // Mark completed only after the folder's entries are fully processed.
      walked.add(folder)
    }
  }

  /**
   * Read a byte range of a file. Used only by the fallback verifier for files
   * lacking a server checksum.
   */
  async fetchRange(
    path: string,
    start: number,
    end: number
  ): Promise<Uint8Array> {
    const url = `${this.webdavBase}/${path}`
    const res = await this.request(url, {
      headers: { Range: `bytes=${start}-${end}` }
    })
    if (!res.ok && res.status !== 206) {
      throw new Error(`Range fetch failed: ${res.status} ${url}`)
    }
    return new Uint8Array(await res.arrayBuffer())
  }

  /** Read the entire file. Fallback only. */
  async fetchFull(path: string): Promise<Uint8Array> {
    const url = `${this.webdavBase}/${path}`
    const res = await this.request(url)
    if (!res.ok) throw new Error(`Fetch failed: ${res.status} ${url}`)
    return new Uint8Array(await res.arrayBuffer())
  }

  /** Delete a file. */
  async deleteFile(path: string): Promise<boolean> {
    const url = `${this.webdavBase}/${path}`
    const res = await this.request(url, { method: 'DELETE' })
    return res.ok
  }
}

/**
 * Parse a WebDAV multistatus (PROPFIND) XML document into WebDAVFile[].
 *
 * Uses fast-xml-parser (pure JS, works in Web Workers where DOMParser is
 * unavailable). Handles the `oc:checksums` container (one or more
 * `oc:checksum` children, each with space-separated ALGO:hash pairs) and
 * resolves relative hrefs against the drive base + the folder being listed.
 */
const xmlParser = new XMLParser({
  ignoreAttributes: true,
  attributeNamePrefix: '@_',
  // Keep namespace prefixes (d:, oc:) in tag names
  preserveOrder: false
})

function parseMultistatus(
  xml: string,
  webdavBase: string,
  folder: string
): WebDAVFile[] {
  const root = xmlParser.parse(xml)
  const multistatus = root['d:multistatus']
  if (!multistatus) return []

  let responses = multistatus['d:response']
  if (!responses) return []
  if (!Array.isArray(responses)) responses = [responses]

  // The drive base path (e.g. /dav/spaces/... or /remote.php/dav/files/user)
  // used to strip hrefs.
  const baseHref = webdavBase.replace(location.origin, '')
  const out: WebDAVFile[] = []

  for (const resp of responses) {
    const href = resp['d:href']
    if (!href) continue

    let decodedHref = href
    try {
      decodedHref = decodeURIComponent(href)
    } catch {
      /* keep as-is */
    }

    // Strip the drive base to get the path relative to the drive root.
    let rel = decodedHref
    if (decodedHref.startsWith(baseHref)) {
      rel = decodedHref.slice(baseHref.length)
    }
    rel = rel.replace(/^\/+/, '')

    // The root response (href == base) represents the folder itself; skip it
    // when listing a folder (we only want its children).
    if (folder === '' && rel === '') continue

    // WebDAV multistatus wraps properties in <d:propstat> elements, each with
    // its own <d:status>. We only trust properties from 200-status propstats.
    let propstats = resp['d:propstat']
    if (!propstats) continue
    if (!Array.isArray(propstats)) propstats = [propstats]

    // Merge all properties from successful (200) propstats.
    const merged: Record<string, any> = {}
    for (const ps of propstats) {
      const status = ps['d:status']
      if (status && !String(status).includes('200')) continue
      const prop = ps['d:prop']
      if (!prop) continue
      for (const [key, val] of Object.entries(prop)) {
        merged[key] = val
      }
    }

    // resourcetype: presence of the <d:collection/> key means it's a folder.
    // Note: fast-xml-parser represents self-closing <d:collection/> as an
    // empty value ('' or null), so we must check key presence, not truthiness.
    const resourcetype = merged['d:resourcetype']
    const isCollection =
      resourcetype != null &&
      typeof resourcetype === 'object' &&
      'd:collection' in resourcetype

    // getcontentlength
    const sizeRaw = merged['d:getcontentlength']
    const size = sizeRaw != null && sizeRaw !== ''
      ? parseInt(String(sizeRaw), 10) || 0
      : 0

    // getlastmodified
    const modRaw = merged['d:getlastmodified']
    let mtime = 0
    if (modRaw != null && modRaw !== '') {
      const t = Date.parse(String(modRaw))
      if (!Number.isNaN(t)) mtime = t
    }

    // oc:fileid
    const fidRaw = merged['oc:fileid']
    const fileid = fidRaw != null && fidRaw !== '' ? String(fidRaw) : null

    // oc:checksums -> one or more oc:checksum elements
    const checksumsContainer = merged['oc:checksums']
    let checksums: ChecksumMap = {}
    if (checksumsContainer != null && checksumsContainer !== '') {
      const checksumEl =
        typeof checksumsContainer === 'object'
          ? checksumsContainer['oc:checksum']
          : checksumsContainer
      let texts: string[]
      if (Array.isArray(checksumEl)) {
        texts = checksumEl.map((c) =>
          typeof c === 'object' && c !== null ? String((c as any)['#text'] ?? '') : String(c)
        )
      } else if (checksumEl != null && checksumEl !== '') {
        texts = [
          typeof checksumEl === 'object'
            ? String((checksumEl as any)['#text'] ?? '')
            : String(checksumEl)
        ]
      } else {
        texts = []
      }
      checksums = mergeChecksums(texts.filter(Boolean))
    }

    out.push({
      path: rel,
      isCollection,
      size,
      mtime,
      fileid,
      checksums
    })
  }

  return out
}
