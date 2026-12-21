// Run only on the private staging copy, before restore.sh makes it available to Nitro.
import './application-imports.mjs'
import Database from 'better-sqlite3'
import { statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { reconcileRestore } from './restore-safety.mjs'

const [stagePath, sourcePath] = process.argv.slice(2)
if (!stagePath || !sourcePath)
  throw new Error('Provide a staged archive and the latest erasure source database.')
const stageFile = statSync(stagePath, { bigint: true })
const sourceFile = statSync(sourcePath, { bigint: true })
if (
  !stageFile.isFile() ||
  !sourceFile.isFile() ||
  (stageFile.dev === sourceFile.dev && stageFile.ino === sourceFile.ino)
) {
  throw new Error('Erasure source and staged archive must be separate database files.')
}

const { createDatabaseHandle, runDatabaseMigrations } = await import('../server/db/client.ts')
const { writeAuditLog } = await import('../server/utils/audit.ts')
const { eraseLeadsPiiAtomic } = await import('../server/utils/entitlement-service.ts')
const { retentionConflict, runRetentionBatch } = await import('../server/utils/retention.ts')
const source = new Database(sourcePath, { readonly: true, fileMustExist: true })
try {
  source.pragma('query_only = ON')
  source.exec('BEGIN')
  if (
    source.pragma('integrity_check', { simple: true }) !== 'ok' ||
    source.pragma('foreign_key_check').length
  )
    throw new Error('Erasure source failed integrity check.')
  const erased = source
    .prepare(
      `SELECT id FROM leads WHERE erased_at_ms IS NOT NULL
     UNION
     SELECT entity_id FROM audit_logs WHERE category='ACCESS' AND entity_type='lead'
       AND action='DSAR_ERASE_RETAINED'`
    )
    .pluck()
  const stage = createDatabaseHandle(stagePath)
  const db = stage.sqlite
  try {
    db.pragma('secure_delete = ON')
    runDatabaseMigrations(stage, fileURLToPath(new URL('../drizzle/', import.meta.url)))
    const nowMs = Date.now()
    const system = { actorUserId: null, actorRole: 'system', nowMs }
    const totals = db
      .transaction(() => {
        const safety = reconcileRestore(db, source, nowMs)
        let reapplied = 0
        let retained = 0
        const leadExists = db.prepare('SELECT 1 FROM leads WHERE id=?')
        const markerExists = db.prepare(
          "SELECT 1 FROM audit_logs WHERE category='ACCESS' AND entity_type='lead' AND entity_id=? AND action='DSAR_ERASE_RETAINED'"
        )
        const batch = []
        for (const id of erased.iterate()) {
          // This backup may predate the lead. Keep only its opaque ID for subsequent restores.
          if (!leadExists.get(id)) {
            if (!markerExists.get(id)) {
              writeAuditLog(db, {
                category: 'ACCESS',
                action: 'DSAR_ERASE_RETAINED',
                actorRole: 'system',
                entityType: 'lead',
                entityId: id,
                createdAtMs: nowMs,
              })
              retained++
            }
            continue
          }
          batch.push(id)
          if (batch.length === 100) {
            reapplied += eraseLeadsPiiAtomic(db, { ...system, leadIds: batch }).erasedLeads
            batch.length = 0
          }
        }
        reapplied += eraseLeadsPiiAtomic(db, { ...system, leadIds: batch }).erasedLeads
        const days = db
          .prepare('SELECT data_retention_days FROM clinic_settings WHERE id=1')
          .pluck()
          .get()
        if (retentionConflict(db, days, nowMs))
          throw new Error(
            'The archive conflicts with the current retention period. Reconcile the affected certificates offline.'
          )
        let expired = 0
        let count
        do {
          count = runRetentionBatch(db, nowMs).erasedLeads
          expired += count
        } while (count === 100)
        const totals = { ...safety, reapplied, retained, expired }
        writeAuditLog(db, {
          category: 'ACCESS',
          action: 'RESTORE_RECONCILED',
          actorRole: 'system',
          entityType: 'database',
          entityId: 'restore',
          diff: totals,
          createdAtMs: nowMs,
        })
        return totals
      })
      .immediate()
    db.exec('VACUUM')
    if (
      db.pragma('integrity_check', { simple: true }) !== 'ok' ||
      db.pragma('foreign_key_check').length
    )
      throw new Error('Staging database failed verification.')
    // restore.sh installs the single staged DB file, never a live WAL.
    const [checkpoint] = db.pragma('wal_checkpoint(TRUNCATE)')
    if (checkpoint.busy || checkpoint.log > 0) throw new Error('Staging checkpoint failed.')
    console.log('Restore privacy check completed', totals)
  } finally {
    db.close()
  }
} finally {
  source.close()
}
