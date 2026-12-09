/**
 * BLAKE3 hashing helpers.
 *
 * These are used ONLY as a fallback for the rare files that lack a
 * server-side SHA1 (legacy uploads / failed assimilation). The common
 * case is matched purely on OpenCloud's precomputed SHA1, so no content
 * is downloaded and no client-side hashing is needed.
 */
import { blake3 } from '@noble/hashes/blake3.js'
import { bytesToHex } from '@noble/hashes/utils.js'

/** Sample size for the fast pre-filter (head / middle / tail). */
export const SAMPLE_SIZE = 64 * 1024 // 64 KB

/**
 * Hash three samples (head, middle, tail) of a file into a single combined
 * digest. Cheap enough to run on many candidate files before committing to a
 * full download.
 */
export function sampleHash(head: Uint8Array, middle: Uint8Array, tail: Uint8Array): string {
  const h = blake3.create()
  h.update(head)
  h.update(middle)
  h.update(tail)
  return bytesToHex(h.digest())
}

/**
 * Hash an entire file (full content) into a BLAKE3 digest. Used only for
 * small files where a full download is cheap.
 */
export function fullHash(data: Uint8Array): string {
  return bytesToHex(blake3(data))
}
