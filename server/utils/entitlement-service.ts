import type { SqliteClient } from '../db/client'
import {
  canExtendOrVoidEntitlement,
  canUnredeemEntitlement,
  getEffectiveEntitlementStatus,
  extensionLimitMs,
} from '../../shared/domain/entitlement-state'
import {
  formatMskDateLongRu,
  formatMskDateTimeRu,
  mskDateEndInclusiveMs,
  parseRuOrIsoDateToYmd,
} from '../../shared/domain/msk'
import { writeAuditLog } from './audit'
import { getClinicSettingsRow, safeJsonParse, type DbEntitlementRow } from './campaign-mapper'

type ServiceErrorResult = {
  ok: false
  statusCode: number
  code: string
  message: string
  details?: Record<string, unknown>
}

type RedeemResult =
  | {
      ok: true
      redeemedAtMs: number
      redeemedAtMsk: string
    }
  | ServiceErrorResult

/**
 * Atomic single-use redemption (INV-9.1, AT-11, AT-14, A8).
 */
export function redeemEntitlementAtomic(
  sqlite: SqliteClient,
  params: {
    entitlementId: string
    actorUserId: string
    actorRole: string
    note?: string
    nowMs?: number
  }
): RedeemResult {
  const cleanNote = params.note?.trim() || null

  const tx = sqlite.transaction((): RedeemResult => {
    const nowMs = params.nowMs ?? Date.now()
    const updateRes = sqlite
      .prepare(
        `UPDATE entitlements
         SET status = 'REDEEMED',
             redeemed_at_ms = ?,
             redeemed_by_user_id = ?,
             redemption_note = COALESCE(?, redemption_note)
         WHERE id = ? AND status = 'ISSUED' AND expires_at_ms >= ?
           AND EXISTS (SELECT 1 FROM leads WHERE id = entitlements.lead_id AND erased_at_ms IS NULL)`
      )
      .run(nowMs, params.actorUserId, cleanNote, params.entitlementId, nowMs)

    if (updateRes.changes === 1) {
      writeAuditLog(sqlite, {
        category: 'ENTITLEMENT',
        action: 'REDEEMED',
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        entityType: 'entitlement',
        entityId: params.entitlementId,
        diff: { prevStatus: 'ISSUED', nextStatus: 'REDEEMED', hasNote: Boolean(cleanNote) },
        createdAtMs: nowMs,
      })
      return {
        ok: true,
        redeemedAtMs: nowMs,
        redeemedAtMsk: formatMskDateTimeRu(nowMs),
      }
    }

    const row = sqlite
      .prepare(
        `SELECT e.id, e.status, e.expires_at_ms, e.redeemed_at_ms, u.name AS redeemed_by_name
         FROM entitlements e
         JOIN leads l ON l.id = e.lead_id AND l.erased_at_ms IS NULL
         LEFT JOIN user u ON u.id = e.redeemed_by_user_id
         WHERE e.id = ?`
      )
      .get(params.entitlementId) as
      | {
          id: string
          status: DbEntitlementRow['status']
          expires_at_ms: number
          redeemed_at_ms: number | null
          redeemed_by_name: string | null
        }
      | undefined

    if (!row) {
      return {
        ok: false,
        statusCode: 404,
        code: 'ENTITLEMENT_NOT_FOUND',
        message: 'Сертификат не найден.',
      }
    }

    if (row.status === 'REDEEMED') {
      const when = row.redeemed_at_ms ? formatMskDateTimeRu(row.redeemed_at_ms) : 'ранее'
      const who = row.redeemed_by_name || 'сотрудником клиники'
      return {
        ok: false,
        statusCode: 409,
        code: 'ALREADY_REDEEMED',
        message: `Сертификат уже использован (${when}, ${who}).`,
        details: {
          redeemedAtMs: row.redeemed_at_ms,
          redeemedAtMsk: when,
          redeemedByName: who,
        },
      }
    }

    if (row.status === 'VOIDED') {
      return {
        ok: false,
        statusCode: 409,
        code: 'ENTITLEMENT_VOIDED',
        message: 'Сертификат аннулирован — погашение невозможно.',
      }
    }

    return {
      ok: false,
      statusCode: 409,
      code: 'ENTITLEMENT_EXPIRED',
      message: `Срок действия сертификата истёк (${formatMskDateTimeRu(row.expires_at_ms)}).`,
    }
  })

  return tx.immediate()
}

type EntitlementState = Pick<DbEntitlementRow, 'id' | 'status' | 'expires_at_ms'> & {
  lead_created_at_ms: number
}

// Read within the same immediate transaction as the mutation and its audit entry.
function loadIssuedEntitlement(
  sqlite: SqliteClient,
  id: string,
  action: 'extend' | 'void'
): { ok: true; row: EntitlementState } | ServiceErrorResult {
  const row = sqlite
    .prepare(
      `SELECT e.id, e.status, e.expires_at_ms, l.created_at_ms AS lead_created_at_ms FROM entitlements e
       JOIN leads l ON l.id = e.lead_id AND l.erased_at_ms IS NULL
       WHERE e.id = ?`
    )
    .get(id) as EntitlementState | undefined
  if (!row) {
    return {
      ok: false,
      statusCode: 404,
      code: 'ENTITLEMENT_NOT_FOUND',
      message: 'Сертификат не найден.',
    }
  }
  if (canExtendOrVoidEntitlement(row.status)) return { ok: true, row }
  const redeemed = row.status === 'REDEEMED'
  const message =
    action === 'extend'
      ? redeemed
        ? 'Нельзя продлить уже погашенный сертификат.'
        : 'Нельзя продлить аннулированный сертификат.'
      : redeemed
        ? 'Погашенный сертификат нельзя аннулировать напрямую — сначала отмените погашение.'
        : 'Сертификат уже аннулирован.'
  return { ok: false, statusCode: 409, code: 'INVALID_TRANSITION', message }
}

/**
 * Audited expiry extension (A8, INV-9.3, INV-9.4, AT-12).
 * Allowed strictly on unredeemed ISSUED (active or expired), even when parent campaign is ENDED.
 * Preserves terms_snapshot.originalExpiresAtMsk immutably.
 */
export function extendEntitlementAtomic(
  sqlite: SqliteClient,
  params: {
    entitlementId: string
    newExpiresDate: string
    reason: string
    actorUserId: string
    actorRole: string
    nowMs?: number
  }
): { ok: true; expiresAtMs: number; expiresAtMsk: string } | ServiceErrorResult {
  const ymd = parseRuOrIsoDateToYmd(params.newExpiresDate)
  if (!ymd) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_DATE',
      message: 'Укажите корректную дату в формате ГГГГ-ММ-ДД или ДД.ММ.ГГГГ.',
    }
  }
  const newExpiresAtMs = mskDateEndInclusiveMs(ymd)

  const tx = sqlite.transaction(
    (): { ok: true; expiresAtMs: number; expiresAtMsk: string } | ServiceErrorResult => {
      const nowMs = params.nowMs ?? Date.now()
      if (newExpiresAtMs < nowMs) {
        return {
          ok: false,
          statusCode: 400,
          code: 'INVALID_DATE',
          message: 'Новая дата окончания не может быть в прошлом.',
        }
      }
      const issued = loadIssuedEntitlement(sqlite, params.entitlementId, 'extend')
      if (!issued.ok) return issued
      const { row } = issued

      // Extending moves the end later, never earlier, and at most 366 days ahead of today.
      if (newExpiresAtMs <= row.expires_at_ms) {
        return {
          ok: false,
          statusCode: 400,
          code: 'INVALID_DATE',
          message: `Новая дата должна быть позже текущего срока (${formatMskDateLongRu(row.expires_at_ms)}).`,
        }
      }
      if (newExpiresAtMs > extensionLimitMs(nowMs)) {
        return {
          ok: false,
          statusCode: 400,
          code: 'INVALID_DATE',
          message: 'Продлить можно не больше чем на год вперёд от сегодняшнего дня.',
        }
      }

      const retentionEnd =
        row.lead_created_at_ms + getClinicSettingsRow(sqlite).data_retention_days * 86_400_000
      if (newExpiresAtMs > retentionEnd) {
        return {
          ok: false,
          statusCode: 409,
          code: 'CERTIFICATE_OUTLIVES_RETENTION',
          message: `Данные заявки хранятся до ${formatMskDateTimeRu(retentionEnd)}. Выберите более раннюю дату окончания сертификата.`,
        }
      }

      const prevEffective = getEffectiveEntitlementStatus(row.status, row.expires_at_ms, nowMs)
      sqlite
        .prepare("UPDATE entitlements SET expires_at_ms = ? WHERE id = ? AND status = 'ISSUED'")
        .run(newExpiresAtMs, row.id)

      writeAuditLog(sqlite, {
        category: 'ENTITLEMENT',
        action: 'EXTENDED',
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        entityType: 'entitlement',
        entityId: row.id,
        reason: params.reason.trim(),
        diff: {
          prevEffectiveStatus: prevEffective,
          prevExpiresAtMs: row.expires_at_ms,
          newExpiresAtMs,
        },
        createdAtMs: nowMs,
      })

      return {
        ok: true,
        expiresAtMs: newExpiresAtMs,
        expiresAtMsk: formatMskDateTimeRu(newExpiresAtMs),
      }
    }
  )

  return tx.immediate()
}

/**
 * Audited VOID (A8, A3, INV-9.3, AT-12).
 * Hard-blocked on REDEEMED/VOIDED; nulls recovery_token_hash (410 Gone);
 * returns 0 stock and preserves anti-repeat.
 */
export function voidEntitlementAtomic(
  sqlite: SqliteClient,
  params: {
    entitlementId: string
    reason: string
    actorUserId: string
    actorRole: string
    nowMs?: number
  }
): { ok: true } | ServiceErrorResult {
  const tx = sqlite.transaction((): { ok: true } | ServiceErrorResult => {
    const nowMs = params.nowMs ?? Date.now()
    const issued = loadIssuedEntitlement(sqlite, params.entitlementId, 'void')
    if (!issued.ok) return issued
    const { row } = issued

    const prevEffective = getEffectiveEntitlementStatus(row.status, row.expires_at_ms, nowMs)
    sqlite
      .prepare(
        `UPDATE entitlements
         SET status = 'VOIDED',
             voided_at_ms = ?,
             voided_by_user_id = ?,
             void_reason = ?,
             recovery_token_hash = NULL,
             recovery_expires_at_ms = NULL
         WHERE id = ? AND status = 'ISSUED'`
      )
      .run(nowMs, params.actorUserId, params.reason.trim(), row.id)

    writeAuditLog(sqlite, {
      category: 'ENTITLEMENT',
      action: 'VOIDED',
      actorUserId: params.actorUserId,
      actorRole: params.actorRole,
      entityType: 'entitlement',
      entityId: row.id,
      reason: params.reason.trim(),
      diff: { prevEffectiveStatus: prevEffective, nextStatus: 'VOIDED', stockReturned: 0 },
      createdAtMs: nowMs,
    })

    return { ok: true }
  })

  return tx.immediate()
}

/**
 * Audited UNREDEEM (A8, AT-14).
 * Strictly from REDEEMED -> ISSUED (clears redeemed_* fields, evaluates deterministically).
 */
export function unredeemEntitlementAtomic(
  sqlite: SqliteClient,
  params: {
    entitlementId: string
    reason: string
    actorUserId: string
    actorRole: string
    nowMs?: number
  }
): { ok: true; effectiveStatus: 'ISSUED' | 'EXPIRED' } | ServiceErrorResult {
  const tx = sqlite.transaction(
    (): { ok: true; effectiveStatus: 'ISSUED' | 'EXPIRED' } | ServiceErrorResult => {
      const nowMs = params.nowMs ?? Date.now()
      const row = sqlite
        .prepare(
          `SELECT e.id, e.status, e.expires_at_ms, e.redeemed_at_ms, e.redeemed_by_user_id
           FROM entitlements e JOIN leads l ON l.id = e.lead_id AND l.erased_at_ms IS NULL
           WHERE e.id = ?`
        )
        .get(params.entitlementId) as
        | {
            id: string
            status: DbEntitlementRow['status']
            expires_at_ms: number
            redeemed_at_ms: number | null
            redeemed_by_user_id: string | null
          }
        | undefined

      if (!row) {
        return {
          ok: false,
          statusCode: 404,
          code: 'ENTITLEMENT_NOT_FOUND',
          message: 'Сертификат не найден.',
        }
      }

      if (!canUnredeemEntitlement(row.status)) {
        return {
          ok: false,
          statusCode: 409,
          code: 'INVALID_TRANSITION',
          message: 'Отменить погашение можно только у погашенного сертификата.',
        }
      }

      sqlite
        .prepare(
          `UPDATE entitlements
         SET status = 'ISSUED',
             redeemed_at_ms = NULL,
             redeemed_by_user_id = NULL,
             redemption_note = NULL
         WHERE id = ? AND status = 'REDEEMED'`
        )
        .run(row.id)

      const effective = getEffectiveEntitlementStatus('ISSUED', row.expires_at_ms, nowMs) as
        'ISSUED' | 'EXPIRED'

      writeAuditLog(sqlite, {
        category: 'ENTITLEMENT',
        action: 'UNREDEEMED',
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        entityType: 'entitlement',
        entityId: row.id,
        reason: params.reason.trim(),
        diff: {
          prevStatus: 'REDEEMED',
          prevRedeemedAtMs: row.redeemed_at_ms,
          prevRedeemedByUserId: row.redeemed_by_user_id,
          nextEffectiveStatus: effective,
        },
        createdAtMs: nowMs,
      })

      return { ok: true, effectiveStatus: effective }
    }
  )

  return tx.immediate()
}

/**
 * Complete 152-FZ DSAR PII Erasure across ALL tables (A4, A5, INV-4.5, INV-9.3).
 * Single atomic BEGIN IMMEDIATE transaction:
 * 1. Auto-VOID open ISSUED entitlements; scrub redemption_note & void_reason; null recovery_token_hash.
 * 2. Null lead PII & identifying attribution (yclid, rb_clickid, ym_uid, entry_url, referrer);
 *    strip personal identifiers (clientIp, userAgent) from consent_snapshot_json keeping only non-identifying legal metadata.
 * 3. Cancel PENDING & scrub payload_text/last_error across ALL telegram_deliveries for those leads.
 * 4. Write PII-free audit_logs(ACCESS / DSAR_ERASE) referencing lead IDs only.
 */
export function eraseLeadsPiiAtomic(
  sqlite: SqliteClient,
  params: {
    leadIds: string[]
    actorUserId: string | null
    actorRole: string
    nowMs?: number
  }
): { erasedLeads: number; voidedEntitlements: number; scrubbedDeliveries: number } {
  const uniqueLeadIds = Array.from(new Set(params.leadIds.filter(Boolean)))
  if (uniqueLeadIds.length === 0) {
    return { erasedLeads: 0, voidedEntitlements: 0, scrubbedDeliveries: 0 }
  }

  const tx = sqlite.transaction(() => {
    const nowMs = params.nowMs ?? Date.now()
    let erasedLeads = 0
    let voidedEntitlements = 0
    let scrubbedDeliveries = 0

    for (const leadId of uniqueLeadIds) {
      const lead = sqlite
        .prepare(
          'SELECT id, attribution_json, consent_snapshot_json, erased_at_ms FROM leads WHERE id = ?'
        )
        .get(leadId) as
        | {
            id: string
            attribution_json: string
            consent_snapshot_json: string
            erased_at_ms: number | null
          }
        | undefined

      if (!lead || lead.erased_at_ms !== null) continue

      // 1. Entitlements: auto-VOID open ISSUED, scrub notes/reasons & revoke recovery cookie everywhere
      const voidRes = sqlite
        .prepare(
          `UPDATE entitlements
           SET status = 'VOIDED',
               voided_at_ms = ?,
               voided_by_user_id = ?,
               void_reason = '[ERASED]',
               redemption_note = NULL,
               recovery_token_hash = NULL,
               recovery_expires_at_ms = NULL
           WHERE lead_id = ? AND status = 'ISSUED' AND expires_at_ms >= ?`
        )
        .run(nowMs, params.actorUserId, leadId, nowMs)
      voidedEntitlements += voidRes.changes

      sqlite
        .prepare(
          `UPDATE entitlements
           SET redemption_note = NULL,
               void_reason = CASE WHEN void_reason IS NOT NULL THEN '[ERASED]' ELSE NULL END,
               recovery_token_hash = NULL,
               recovery_expires_at_ms = NULL
           WHERE lead_id = ?`
        )
        .run(leadId)

      sqlite
        .prepare(
          'DELETE FROM gift_links WHERE account_hash IN (SELECT account_hash FROM gift_deliveries WHERE lead_id=?)'
        )
        .run(leadId)
      sqlite.prepare('DELETE FROM gift_deliveries WHERE lead_id=?').run(leadId)

      // 2. UTM values are free text and can contain identifiers. Retain only the device category.
      const oldAttr = safeJsonParse<Record<string, unknown>>(lead.attribution_json, {})
      const safeAttr = {
        deviceType:
          oldAttr.deviceType === 'mobile' ||
          oldAttr.deviceType === 'tablet' ||
          oldAttr.deviceType === 'desktop'
            ? oldAttr.deviceType
            : null,
        erasedAtMs: nowMs,
      }

      // Scrub consent_snapshot_json (remove IP, UA, submitted contact identifiers — NEVER store phone hash as "anonymous" per A5)
      const oldConsent = safeJsonParse<Record<string, unknown>>(lead.consent_snapshot_json, {})
      const safeConsent = {
        pdnAccepted: Boolean(oldConsent.pdnAccepted),
        marketingAccepted: false,
        pdnConsentUrl: oldConsent.pdnConsentUrl ?? null,
        privacyPolicyUrl: oldConsent.privacyPolicyUrl ?? null,
        advertisingConsentUrl: oldConsent.advertisingConsentUrl ?? null,
        policySha256: oldConsent.policySha256 ?? null,
        submittedAtMs: oldConsent.submittedAtMs ?? null,
        erasedAtMs: nowMs,
      }

      sqlite
        .prepare(
          `UPDATE leads
           SET canonical_phone = NULL,
               display_name = NULL,
               email = NULL,
               custom_fields_json = NULL,
               follow_up_note = NULL, marketing_consent = 0, next_contact_ms = NULL, contact_attempts = 0,
               attribution_json = ?,
               consent_snapshot_json = ?,
               erased_at_ms = ?,
               erased_by_user_id = ?
           WHERE id = ?`
        )
        .run(
          JSON.stringify(safeAttr),
          JSON.stringify(safeConsent),
          nowMs,
          params.actorUserId,
          leadId
        )
      sqlite.prepare('DELETE FROM journeys WHERE lead_id = ?').run(leadId)
      sqlite.prepare('DELETE FROM follow_up_calls WHERE lead_id = ?').run(leadId)
      erasedLeads += 1

      // 3. Cancel PENDING and scrub payload_text & last_error on ALL telegram_deliveries for this lead (A4)
      const tgRes = sqlite
        .prepare(
          `UPDATE telegram_deliveries
           SET status = CASE WHEN status IN ('PENDING','FAILED') THEN 'CANCELLED' ELSE status END,
               payload_text = '[ERASED]',
               last_error = NULL,
               updated_at_ms = ?
           WHERE lead_id = ?`
        )
        .run(nowMs, leadId)
      scrubbedDeliveries += tgRes.changes

      // 4. PII-free audit entry referencing lead_id ONLY
      writeAuditLog(sqlite, {
        category: 'ACCESS',
        action: 'DSAR_ERASE',
        actorUserId: params.actorUserId,
        actorRole: params.actorRole,
        entityType: 'lead',
        entityId: leadId,
        diff: {
          voidedOpenEntitlements: voidRes.changes,
          scrubbedTelegramDeliveries: tgRes.changes,
        },
        createdAtMs: nowMs,
      })
    }

    return { erasedLeads, voidedEntitlements, scrubbedDeliveries }
  })

  return tx.immediate()
}
