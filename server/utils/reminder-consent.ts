import type { SqliteClient } from '../db/client'
import { writeAuditLog } from './audit'
import { safeJsonParse } from './campaign-mapper'
import { sha256Hex } from './crypto'

type ReminderConsentResult = { ok: true } | { ok: false; reason: 'REVOKED' }

/**
 * Withdraws certificate reminders (the separate advertising consent, 38-FZ Art. 18) for the winner
 * who holds the recovery cookie (A3). The page no longer asks for this consent; a consent given
 * earlier can always be withdrawn.
 */
export function withdrawReminderConsent(
  sqlite: SqliteClient,
  input: { slug: string; entitlementId: string; recoverySecret: string; nowMs?: number }
): ReminderConsentResult {
  return sqlite
    .transaction((): ReminderConsentResult => {
      const nowMs = input.nowMs ?? Date.now()
      const row = sqlite
        .prepare(
          `SELECT e.id AS entitlement_id, e.status, e.recovery_expires_at_ms,
              l.id AS lead_id, l.erased_at_ms, l.marketing_consent, l.consent_snapshot_json
       FROM entitlements e
       JOIN campaigns c ON c.id = e.campaign_id
       JOIN leads l ON l.id = e.lead_id
       WHERE c.slug = ? AND e.id = ? AND e.recovery_token_hash = ? AND l.canonical_phone IS NOT NULL
         AND coalesce(json_extract(e.terms_snapshot_json,'$.giftChannel'),'phone') = 'phone'`
        )
        .get(input.slug, input.entitlementId, sha256Hex(input.recoverySecret)) as
        | {
            entitlement_id: string
            status: 'ISSUED' | 'REDEEMED' | 'VOIDED'
            recovery_expires_at_ms: number | null
            lead_id: string
            erased_at_ms: number | null
            marketing_consent: number
            consent_snapshot_json: string | null
          }
        | undefined

      if (
        !row ||
        row.status === 'VOIDED' ||
        row.erased_at_ms !== null ||
        row.recovery_expires_at_ms === null ||
        nowMs >= row.recovery_expires_at_ms
      ) {
        return { ok: false, reason: 'REVOKED' }
      }
      if (row.marketing_consent) {
        const snapshot = safeJsonParse<Record<string, unknown>>(row.consent_snapshot_json, {})
        const nextSnapshot = {
          ...snapshot,
          marketingAccepted: false,
          marketingWithdrawnAtMs: nowMs,
        }
        sqlite
          .prepare('UPDATE leads SET marketing_consent = 0, consent_snapshot_json = ? WHERE id = ?')
          .run(JSON.stringify(nextSnapshot), row.lead_id)
        writeAuditLog(sqlite, {
          category: 'ENTITLEMENT',
          action: 'MARKETING_CONSENT_WITHDRAWN',
          entityType: 'lead',
          entityId: row.lead_id,
          diff: { entitlementId: row.entitlement_id, source: 'certificate' },
          createdAtMs: nowMs,
        })
      }
      return { ok: true }
    })
    .immediate()
}
