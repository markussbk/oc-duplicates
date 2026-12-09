/**
 * File-type categorisation for display: labels, icons, and accent colours.
 * Used by the UI to group and badge duplicate files by type.
 */

export type FileCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'archive'
  | 'code'
  | 'other'

export interface CategoryMeta {
  label: string
  icon: string
  color: string
}

const EXT_MAP: Record<string, FileCategory> = {
  // images
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image',
  svg: 'image', bmp: 'image', tiff: 'image', tif: 'image', heic: 'image',
  heif: 'image', avif: 'image', ico: 'image', raw: 'image', cr2: 'image',
  nef: 'image', dng: 'image',
  // video
  mp4: 'video', mov: 'video', avi: 'video', mkv: 'video', webm: 'video',
  m4v: 'video', mpg: 'video', mpeg: 'video', wmv: 'video', flv: 'video',
  // audio
  mp3: 'audio', wav: 'audio', flac: 'audio', ogg: 'audio', m4a: 'audio',
  aac: 'audio', wma: 'audio', opus: 'audio', aiff: 'audio',
  // documents
  pdf: 'document', doc: 'document', docx: 'document', txt: 'document',
  rtf: 'document', odt: 'document', xls: 'document', xlsx: 'document',
  ods: 'document', ppt: 'document', pptx: 'document', odp: 'document',
  csv: 'document', tsv: 'document', epub: 'document', md: 'document',
  // archives
  zip: 'archive', tar: 'archive', gz: 'archive', tgz: 'archive', bz2: 'archive',
  '7z': 'archive', rar: 'archive', xz: 'archive',
  // code
  js: 'code', ts: 'code', jsx: 'code', tsx: 'code', json: 'code', html: 'code',
  css: 'code', scss: 'code', less: 'code', py: 'code', rb: 'code', go: 'code',
  rs: 'code', java: 'code', c: 'code', cpp: 'code', h: 'code', cs: 'code',
  php: 'code', sh: 'code', bash: 'code', yml: 'code', yaml: 'code', xml: 'code',
  sql: 'code', swift: 'code', kt: 'code'
}

export const CATEGORY_META: Record<FileCategory, CategoryMeta> = {
  image: { label: 'Images', icon: '🖼️', color: '#0ea5e9' },
  video: { label: 'Video', icon: '🎬', color: '#f43f5e' },
  audio: { label: 'Audio', icon: '🎵', color: '#8b5cf6' },
  document: { label: 'Documents', icon: '📄', color: '#10b981' },
  archive: { label: 'Archives', icon: '📦', color: '#f59e0b' },
  code: { label: 'Code', icon: '💻', color: '#6366f1' },
  other: { label: 'Other', icon: '📁', color: '#64748b' }
}

/** Categorise a file by its extension. */
export function categorize(path: string): FileCategory {
  const name = path.split('/').pop() ?? path
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return 'other'
  const ext = name.slice(dot + 1).toLowerCase()
  return EXT_MAP[ext] ?? 'other'
}

/** Emoji icon for a file's category. */
export function categoryIcon(path: string): string {
  return CATEGORY_META[categorize(path)].icon
}

/** Format a byte count as a human-readable string. */
export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / Math.pow(1024, i)
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[i]}`
}
