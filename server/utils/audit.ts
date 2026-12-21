import { OPERATION_REASONS, type AuditCategory } from '../../shared/constants/domain'
import type { SqliteClient } from '../db/client'

const FORBIDDEN_PII_KEY_RE =
  /phone|canonical_?phone|email|display_?name|customer_?name|^name$|utm|note|message|reason|messenger|custom_?fields|password|secret|token|cookie|user_?agent|ip_?address|client_?ip|^ip$/i

function sanitizeDiffValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[REDACTED]'
  if (value === null || value === undefined) return value
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeDiffValue(item, depth + 1))
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'boolean' && ['hasNote', 'noteUpdated'].includes(k)) {
        out[k] = v
      } else if (FORBIDDEN_PII_KEY_RE.test(k)) {
        out[k] = '[REDACTED]'
      } else {
        out[k] = sanitizeDiffValue(v, depth + 1)
      }
    }
    return out
  }
  return value
}

interface AuditLogInput {
  category: AuditCategory
  action: string
  actorUserId?: string | null
  actorRole?: string | null
  entityType: string
  entityId: string
  reason?: string | null
  diff?: Record<string, unknown> | null
  createdAtMs?: number
}

/**
 * Writes an entry to the append-only unified audit_logs table (INV-9.5, A4, A15).
 * Automatically scrubs prohibited PII keys from diff payloads.
 */
export function writeAuditLog(sqlite: SqliteClient, entry: AuditLogInput): void {
  const safeDiff = entry.diff ? JSON.stringify(sanitizeDiffValue(entry.diff)) : null
  sqlite
    .prepare(
      `INSERT INTO audit_logs
         (category, action, actor_user_id, actor_role, entity_type, entity_id, reason, diff_json, created_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entry.category,
      entry.action,
      entry.actorUserId ?? null,
      entry.actorRole ?? null,
      entry.entityType,
      entry.entityId,
      entry.reason && OPERATION_REASONS.some((reason) => reason === entry.reason)
        ? entry.reason
        : null,
      safeDiff,
      entry.createdAtMs ?? Date.now()
    )
}
