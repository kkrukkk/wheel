import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import * as schema from './schema'
import { getAppEnv } from '../utils/env'

export type SqliteClient = InstanceType<typeof Database>
export type AppDatabase = ReturnType<typeof drizzle<typeof schema>>

function applyMandatoryPragmas(sqlite: SqliteClient): void {
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('synchronous = NORMAL')
  sqlite.pragma('foreign_keys = ON')
  sqlite.pragma('busy_timeout = 5000')
  sqlite.pragma('temp_store = MEMORY')
}

export function ensureAppendOnlyAuditTriggers(sqlite: SqliteClient): void {
  sqlite.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
    BEFORE DELETE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only');
    END;
  `)
}

export function createDatabaseHandle(
  dbPath: string,
  fileMustExist = false
): { sqlite: SqliteClient; db: AppDatabase } {
  if (!fileMustExist && dbPath !== ':memory:') {
    mkdirSync(dirname(resolve(dbPath)), { recursive: true })
  }
  const sqlite = new Database(dbPath, { fileMustExist })
  applyMandatoryPragmas(sqlite)
  // SQLite's built-in LOWER() is ASCII-only; register UTF-8 Cyrillic lowercase helper for admin search.
  sqlite.function('ulower', { deterministic: true }, (value: unknown) =>
    typeof value === 'string' ? value.toLocaleLowerCase('ru-RU') : value
  )
  const db = drizzle(sqlite, { schema })
  return { sqlite, db }
}

export function runDatabaseMigrations(
  handle: { sqlite: SqliteClient; db: AppDatabase },
  migrationsFolder: string = resolve(process.cwd(), 'drizzle')
): void {
  const bookingUrl = getAppEnv().NUXT_PUBLIC_SQNS_BOOKING_URL
  migrate(handle.db, { migrationsFolder })
  handle.sqlite
    .prepare(
      `INSERT INTO clinic_settings (id, default_sqns_booking_url, updated_at_ms)
       VALUES (1, ?, ?) ON CONFLICT(id) DO NOTHING`
    )
    .run(bookingUrl, Date.now())
  ensureAppendOnlyAuditTriggers(handle.sqlite)
}

export function openMigratedDatabase(dbPath: string) {
  const handle = createDatabaseHandle(dbPath)
  try {
    runDatabaseMigrations(handle)
    return handle
  } catch (error) {
    handle.sqlite.close()
    throw error
  }
}

export function assertDatabaseReady(sqlite: SqliteClient): void {
  const journal = JSON.parse(readFileSync(resolve('drizzle/meta/_journal.json'), 'utf8')) as {
    entries: { when: number }[]
  }
  const applied = sqlite
    .prepare('SELECT created_at FROM __drizzle_migrations ORDER BY created_at')
    .pluck()
    .all()
  if (
    !applied.length ||
    applied.length !== journal.entries.length ||
    applied.some((when, i) => when !== journal.entries[i]?.when)
  ) {
    throw new Error('Database migration history does not match this release. Check DATABASE_PATH.')
  }
  const triggers = sqlite
    .prepare(
      "SELECT count(*) FROM sqlite_master WHERE type='trigger' AND tbl_name='audit_logs' AND name IN ('trg_audit_logs_no_update','trg_audit_logs_no_delete')"
    )
    .pluck()
    .get()
  if (triggers !== 2 || !sqlite.prepare('SELECT 1 FROM clinic_settings WHERE id=1').get())
    throw new Error('Database is not ready for this release')
}

// In production only the migration CLI may create a database or update its schema.
export function openProductionDatabase(path: string) {
  const handle = createDatabaseHandle(path, true)
  try {
    assertDatabaseReady(handle.sqlite)
    return handle
  } catch (error) {
    handle.sqlite.close()
    throw error
  }
}

let singleton: { sqlite: SqliteClient; db: AppDatabase } | null = null

function getDbHandle(): { sqlite: SqliteClient; db: AppDatabase } {
  if (!singleton) {
    const env = getAppEnv()
    singleton =
      env.NODE_ENV === 'production'
        ? openProductionDatabase(env.DATABASE_PATH)
        : openMigratedDatabase(env.DATABASE_PATH)
  }
  return singleton
}

export function getDb(): AppDatabase {
  return getDbHandle().db
}

export function getSqlite(): SqliteClient {
  return getDbHandle().sqlite
}
