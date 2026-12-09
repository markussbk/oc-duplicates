/**
 * Tiered duplicate detection.
 *
 *   Tier 1  Group by size        -> unique-size files are eliminated instantly.
 *   Tier 2  Match by checksum    -> server-side SHA1, no download.
 *   Tier 3  Verify by sampling   -> client-side BLAKE3, only for the rare
 *                                   files that lack a server SHA1.
 *
 * Tiers 1 and 2 are pure and synchronous (see {@link detectByChecksum}).
 * Tier 3 needs to download content, so the worker orchestrates it and hands
 * the resulting sample hashes back here via {@link groupVerified}.
 */
import { matchByChecksum, bestAlgo, type ChecksumMap } from './checksum'
import type { CollectedFile } from './checkpoint'

/** A file that has been identified as part of a duplicate group. */
export interface DetectedFile {
  path: string
  size: number
  mtime: number
  /** server resource id (oc:fileid), used for file highlighting in the UI */
  id: string | null
  checksums: ChecksumMap
  /** which mechanism confirmed this file: 'sha1' | 'sample' | 'full' */
  matchedBy: string | null
}

/** A group of 2+ duplicate files. */
export interface DuplicateGroup {
  /** stable id (derived from members) for use as a Vue list key */
  id: string
  size: number
  files: DetectedFile[]
  /** bytes reclaimable = size * (files.length - 1) */
  wastedBytes: number
}

/** Derive a stable, short id from a set of file paths + size. */
function groupId(files: { path: string }[], size: number): string {
  const key = `${size}:${[...files.map((f) => f.path)].sort().join('\n')}`
  // FNV-1a 32-bit -> hex; cheap and stable for list keys.
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16)
}

/** The final result surfaced to the UI. */
export interface DetectionResult {
  groups: DuplicateGroup[]
  totalFiles: number
  duplicateFiles: number
  wastedBytes: number
  scannedAt: number
}

function toDetected(f: CollectedFile, matchedBy: string | null): DetectedFile {
  return {
    path: f.path,
    size: f.size,
    mtime: f.mtime,
    id: f.id,
    checksums: f.checksums,
    matchedBy
  }
}

/**
 * Group files by size, keeping only size-buckets with 2+ members. Files with a
 * unique size cannot be duplicates and are dropped here (the cheap first cut).
 */
export function groupBySize(files: CollectedFile[]): Map<number, CollectedFile[]> {
  const map = new Map<number, CollectedFile[]>()
  for (const f of files) {
    const bucket = map.get(f.size)
    if (bucket) bucket.push(f)
    else map.set(f.size, [f])
  }
  for (const [size, bucket] of map) {
    if (bucket.length < 2) map.delete(size)
  }
  return map
}

/**
 * Tiers 1 + 2: pure, synchronous duplicate detection using server checksums.
 *
 * @returns `groups` (confirmed duplicates) and `toVerify` (files sharing a
 *          size with 1+ other file but lacking a usable server checksum —
 *          these need the sampling fallback).
 */
export function detectByChecksum(
  files: CollectedFile[]
): { groups: DuplicateGroup[]; toVerify: CollectedFile[] } {
  const sizeGroups = groupBySize(files)
  const groups: DuplicateGroup[] = []
  const toVerify: CollectedFile[] = []

  for (const [size, bucket] of sizeGroups) {
    const { groups: confirmed, unconfirmed } = matchByChecksum(bucket)
    for (const g of confirmed) {
      const detected = g.map((f) => toDetected(f, bestAlgo(f.checksums)))
      groups.push({
        id: groupId(detected, size),
        size,
        files: detected,
        wastedBytes: size * (g.length - 1)
      })
    }
    // A lone unconfirmed file has no peer to be a duplicate of; only verify
    // when 2+ files at this size all escaped checksum matching.
    if (unconfirmed.length >= 2) {
      toVerify.push(...unconfirmed)
    }
  }

  groups.sort((a, b) => b.wastedBytes - a.wastedBytes)
  return { groups, toVerify }
}

/** A file that has been verified client-side, carrying its sample hash. */
export interface VerifiedFile {
  file: CollectedFile
  /** client-computed BLAKE3 digest (sample or full) */
  hash: string
  /** 'sample' for head/mid/tail, 'full' for whole-file */
  kind: 'sample' | 'full'
}

/**
 * Tier 3: group client-verified files into duplicate groups. Files are grouped
 * by (size, hash); any group of 2+ is a confirmed duplicate set.
 */
export function groupVerified(verified: VerifiedFile[]): DuplicateGroup[] {
  const map = new Map<string, VerifiedFile[]>()
  for (const v of verified) {
    const key = `${v.file.size}:${v.hash}`
    const bucket = map.get(key)
    if (bucket) bucket.push(v)
    else map.set(key, [v])
  }

  const groups: DuplicateGroup[] = []
  for (const bucket of map.values()) {
    if (bucket.length < 2) continue
    const size = bucket[0].file.size
    const detected = bucket.map((v) => toDetected(v.file, v.kind))
    groups.push({
      id: groupId(detected, size),
      size,
      files: detected,
      wastedBytes: size * (bucket.length - 1)
    })
  }
  groups.sort((a, b) => b.wastedBytes - a.wastedBytes)
  return groups
}

/**
 * Assemble the final {@link DetectionResult} from a set of groups and the
 * total number of files scanned.
 */
export function buildResult(
  groups: DuplicateGroup[],
  totalFiles: number
): DetectionResult {
  const duplicateFiles = groups.reduce((n, g) => n + (g.files.length - 1), 0)
  const wastedBytes = groups.reduce((n, g) => n + g.wastedBytes, 0)
  return {
    groups,
    totalFiles,
    duplicateFiles,
    wastedBytes,
    scannedAt: Date.now()
  }
}
