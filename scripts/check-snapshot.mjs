import './application-imports.mjs'
import Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const { MANAGED_UPLOAD_PATH } = await import('../shared/constants/campaign-art.ts')
const [snapshot, uploads, sourceDb, sourceUploads] = process.argv.slice(2)
if (!snapshot || !uploads || Boolean(sourceDb) !== Boolean(sourceUploads))
  throw new Error(
    'Expected a snapshot and uploads directory, optionally followed by their sources.'
  )

if (sourceDb) {
  // An absent or empty live database must never become a plausible new backup.
  if (!lstatSync(sourceDb).isFile() || !lstatSync(sourceDb).size || existsSync(snapshot))
    throw new Error('Invalid snapshot source or destination.')
  const source = new Database(sourceDb, { readonly: true, fileMustExist: true })
  try {
    source.prepare('VACUUM INTO ?').run(snapshot)
  } finally {
    source.close()
  }
  mkdirSync(uploads, { mode: 0o700 })
}

function checkMedia() {
  const root = sourceUploads || uploads
  const files = new Set()
  if (!existsSync(root)) return files
  if (!lstatSync(root).isDirectory()) throw new Error('Invalid uploads directory.')
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const name = entry.name
    // Uploads become visible only after the atomic rename. Never accept staging files in archives.
    if (
      sourceUploads &&
      entry.isFile() &&
      /^\.[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}\.tmp$/.test(name)
    )
      continue
    if (!entry.isFile() || !MANAGED_UPLOAD_PATH.test('/uploads/' + name))
      throw new Error('Unexpected entry in the managed uploads directory.')
    const path = join(uploads, name)
    if (sourceUploads) copyFileSync(join(root, name), path)
    const info = lstatSync(path)
    if (!info.isFile() || info.nlink !== 1 || !info.size) throw new Error('Invalid upload.')
    // The current sanitizer uses the first 40 hex digits of the WebP content hash.
    if (
      /^[a-f0-9]{40}\.webp$/.test(name) &&
      !createHash('sha256').update(readFileSync(path)).digest('hex').startsWith(name.slice(0, 40))
    )
      throw new Error('Media checksum mismatch.')
    files.add('/uploads/' + name)
  }
  return files
}

if (!lstatSync(snapshot).isFile() || lstatSync(snapshot).nlink !== 1)
  throw new Error('Expected a standalone database file.')
const db = new Database(snapshot, { readonly: true, fileMustExist: true })
try {
  db.pragma('query_only = ON')
  if (
    db.pragma('integrity_check', { simple: true }) !== 'ok' ||
    db.pragma('foreign_key_check').length
  )
    throw new Error('Snapshot failed SQLite verification.')
  const counts = db
    .prepare(
      `SELECT (SELECT count(*) FROM campaigns) campaigns,
    (SELECT count(*) FROM entitlements) entitlements, (SELECT count(*) FROM leads) leads
    FROM clinic_settings WHERE id=1`
    )
    .get()
  if (!counts) throw new Error('Missing clinic settings in snapshot.')
  const files = checkMedia()
  function requireMedia(path) {
    if (typeof path === 'string' && MANAGED_UPLOAD_PATH.test(path) && !files.has(path))
      throw new Error('The snapshot references a missing upload.')
  }
  for (const path of db
    .prepare('SELECT DISTINCT icon_path FROM campaign_sectors WHERE icon_path IS NOT NULL')
    .pluck()
    .iterate())
    requireMedia(path)
  for (const [table, columns] of Object.entries({
    campaigns: ['appearance_config_json', 'pending_draft_json'],
    campaign_sectors: ['result_override_json'],
    entitlements: ['terms_snapshot_json'],
    campaign_versions: ['payload_json'],
  })) {
    for (const column of columns) {
      for (const path of db
        .prepare(
          `SELECT DISTINCT j.value FROM ${table} t,json_tree(t.${column}) j
        WHERE j.key IN ('backgroundImagePath','logoImagePath','ogImagePath','iconPath','resultImagePath','imagePath')
          AND j.value LIKE '/uploads/%'`
        )
        .pluck()
        .iterate())
        requireMedia(path)
    }
  }
  console.log('Verified SQLite and uploads', { ...counts, uploads: files.size })
} finally {
  db.close()
}
