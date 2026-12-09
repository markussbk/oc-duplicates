/**
 * Checksum parsing and matching for OpenCloud server-side SHA1 hashes.
 *
 * OpenCloud (ownCloud / OCIS) precomputes file checksums server-side and
 * exposes them through the WebDAV `oc:checksums` property. We use only SHA1
 * (the server's default and most widely populated algorithm). Files without
 * a server SHA1 fall back to client-side BLAKE3 verification.
 *
 * The `oc:checksums` property is a container holding one or more
 * `<oc:checksum>` elements, each carrying space-separated `ALGO:hash` pairs,
 * e.g.:
 *
 *   <oc:checksums>
 *     <oc:checksum>SHA1:1c68ea… MD5:2205e4… ADLER32:058801ab</oc:checksum>
 *   </oc:checksums>
 *
 * We extract only the SHA1 value.
 */

/** A file's parsed server-side SHA1 checksum (empty object if absent). */
export type ChecksumMap = { sha1?: string }

/**
 * Parse the raw text of an `<oc:checksum>` element, extracting only the SHA1
 * value. Accepts the space-separated `ALGO:hash` format and is tolerant of
 * mixed-case labels and extra whitespace.
 *
 * @param raw - raw text content of an `<oc:checksum>` element
 * @returns a ChecksumMap with `sha1` set, or an empty object
 */
export function parseChecksumText(raw: string | null | undefined): ChecksumMap {
  if (!raw) return {}

  const tokens = raw.trim().split(/\s+/)
  for (const token of tokens) {
    const sep = token.indexOf(':')
    if (sep <= 0) continue
    const algo = token.slice(0, sep).trim().toUpperCase()
    const value = token.slice(sep + 1).trim().toLowerCase()
    if (algo === 'SHA1' && value) {
      return { sha1: value }
    }
  }
  return {}
}

/**
 * Merge multiple `<oc:checksum>` element texts, keeping the first SHA1 found.
 */
export function mergeChecksums(texts: Array<string | null | undefined>): ChecksumMap {
  for (const text of texts) {
    const parsed = parseChecksumText(text)
    if (parsed.sha1) return parsed
  }
  return {}
}

/**
 * Return the algorithm name a file's checksum was confirmed with, or null.
 */
export function bestAlgo(checksums: ChecksumMap): string | null {
  return checksums.sha1 ? 'sha1' : null
}

/**
 * A stable fingerprint for fast grouping. Returns null when the file has
 * no server SHA1.
 */
export function checksumFingerprint(checksums: ChecksumMap): string | null {
  return checksums.sha1 ? `sha1:${checksums.sha1}` : null
}

/**
 * Core tier-2 matcher. Given a group of files that all share the same size,
 * partition them into confirmed duplicate sub-groups using their SHA1 values.
 * Files with no SHA1 are returned as `unconfirmed` for client-side BLAKE3
 * verification.
 *
 * @param files - files sharing one size, each with parsed checksums
 * @returns { groups, unconfirmed } where `groups` are confirmed duplicate
 *          sub-groups (2+ members with equal SHA1) and `unconfirmed` are
 *          files without a server SHA1.
 */
export function matchByChecksum<T extends { path: string; checksums: ChecksumMap }>(
  files: T[]
): { groups: T[][]; unconfirmed: T[] } {
  const buckets = new Map<string, T[]>()
  const unconfirmed: T[] = []

  for (const file of files) {
    const sha1 = file.checksums.sha1
    if (!sha1) {
      unconfirmed.push(file)
      continue
    }
    const bucket = buckets.get(sha1)
    if (bucket) bucket.push(file)
    else buckets.set(sha1, [file])
  }

  const groups: T[][] = []
  for (const bucket of buckets.values()) {
    if (bucket.length >= 2) groups.push(bucket)
  }

  return { groups, unconfirmed }
}
