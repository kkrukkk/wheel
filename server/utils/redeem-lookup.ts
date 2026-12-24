import { getEffectiveEntitlementStatus } from '../../shared/domain/entitlement-state'
import { formatMskDateTimeRu } from '../../shared/domain/msk'
import { extractLookupPhoneDigits, formatPhoneDisplay } from '../../shared/domain/phone'
import { parseRedeemQuery } from '../../shared/domain/redeem-lookup'
import type { SqliteClient } from '../db/client'
import { writeAuditLog } from './audit'
import {
  frozenConditions,
  safeJsonParse,
  type DbEntitlementRow,
  type FrozenTermsSnapshot,
} from './campaign-mapper'

interface LookupJoinedRow {
  entitlement_id: string
  issued_at_ms: number
  lead_opaque_id: string
  campaign_id: string
  campaign_name: string
  campaign_slug: string
  customer_name: string | null
  canonical_phone: string | null
  follow_up_note: string | null
  code: string
  code_mode: 'AUTO_GENERATED' | 'STATIC'
  status: DbEntitlementRow['status']
  expires_at_ms: number
  terms_snapshot_json: string
  redeemed_at_ms: number | null
  redeemed_by_name: string | null
  redemption_note: string | null
  void_reason: string | null
}

/** A longer list is no help at the desk: the page asks for a more exact number instead. */
const LIST_LIMIT = 20

function mapLookupRow(row: LookupJoinedRow, nowMs: number) {
  const snap = safeJsonParse<Partial<FrozenTermsSnapshot>>(row.terms_snapshot_json, {})
  const effectiveStatus = getEffectiveEntitlementStatus(row.status, row.expires_at_ms, nowMs)
  return {
    entitlementId: row.entitlement_id,
    leadOpaqueId: row.lead_opaque_id,
    campaignId: row.campaign_id,
    campaignName: row.campaign_name,
    campaignSlug: row.campaign_slug,
    customerName: row.customer_name || '',
    canonicalPhone: row.canonical_phone || '',
    phoneFormatted: row.canonical_phone
      ? formatPhoneDisplay(row.canonical_phone)
      : 'По персональному коду',
    prizeNominal: snap.shortLabel || 'Подарок',
    prizeTitle: snap.fullTitle || 'Подарочный сертификат',
    event: snap.event ?? null,
    ...frozenConditions(snap),
    code: row.code,
    codeMode: row.code_mode,
    status: effectiveStatus,
    expiresAtMs: row.expires_at_ms,
    expiresAtMsk: formatMskDateTimeRu(row.expires_at_ms),
    originalExpiresAtMsk: snap.originalExpiresAtMsk || formatMskDateTimeRu(row.expires_at_ms),
    redeemedAtMsk: row.redeemed_at_ms ? formatMskDateTimeRu(row.redeemed_at_ms) : null,
    redeemedBy: row.redeemed_by_name || null,
    redemptionNote: row.redemption_note || null,
    voidReason: row.void_reason || null,
    staffNote: row.follow_up_note || '',
  }
}

export function lookupCertificates(
  sqlite: SqliteClient,
  { q: rawQ, phone = '', candidateId }: { q: string; phone?: string; candidateId?: string },
  nowMs = Date.now()
) {
  const parsed = parseRedeemQuery(rawQ)
  const testCodeRejected = parsed.code.startsWith('TEST')
  const response = { query: rawQ, testCodeRejected, requirePhoneForStaticCode: false }
  if (!rawQ || testCodeRejected) return { ...response, matches: [] }

  const baseSelect = `
    SELECT
      e.id AS entitlement_id,
      l.opaque_id AS lead_opaque_id,
      e.campaign_id,
      c.name AS campaign_name,
      c.slug AS campaign_slug,
      l.display_name AS customer_name,
      l.canonical_phone,
      l.follow_up_note,
      e.code,
      e.code_mode,
      e.status,
      e.expires_at_ms,
      e.created_at_ms AS issued_at_ms,
      e.terms_snapshot_json,
      e.redeemed_at_ms,
      u.name AS redeemed_by_name,
      e.redemption_note,
      e.void_reason
    FROM entitlements e
    JOIN leads l ON l.id = e.lead_id AND l.erased_at_ms IS NULL
    JOIN campaigns c ON c.id = e.campaign_id
    LEFT JOIN user u ON u.id = e.redeemed_by_user_id
  `

  // Valid gifts come first. Keep identical displayed expiry minutes contiguous within each
  // of the two groups so the last visible result can be checked against the rest of its minute.
  const byExpiry = `ORDER BY CASE WHEN e.status='ISSUED' AND e.expires_at_ms >= ?
      THEN e.expires_at_ms END ASC NULLS LAST, e.expires_at_ms DESC, e.id`

  // A configured code may contain spaces or begin with REME without a hyphen.
  // Prefer the literal code to the shorthand accepted for dictated automatic codes.
  const literal = rawQ.toUpperCase()
  const shared = sqlite
    .prepare(
      `SELECT code FROM entitlements WHERE code_mode='STATIC' AND ulower(code) IN (ulower(?), ulower(?))
     ORDER BY ulower(code) = ulower(?) DESC LIMIT 1`
    )
    .get(literal, parsed.code, literal) as { code: string } | undefined
  if (shared) {
    const digits = extractLookupPhoneDigits(phone)
    if (digits.length < 4) return { ...response, requirePhoneForStaticCode: true, matches: [] }
    // Historical shared and personal codes can collide. Verify the phone for both.
    const rows = sqlite
      .prepare(
        `${baseSelect} WHERE ulower(e.code) = ulower(?)
       AND l.canonical_phone LIKE ? ${byExpiry}`
      )
      .iterate(shared.code, `%${digits}`, nowMs) as Iterable<LookupJoinedRow>
    return presentLookup(rows, rawQ, nowMs, true, candidateId)
  }

  const exact = sqlite
    .prepare(
      `${baseSelect} WHERE e.code_mode = 'AUTO_GENERATED' AND UPPER(e.code) IN (?, ?)
     ${byExpiry}`
    )
    .all(literal, parsed.code, nowMs) as LookupJoinedRow[]
  if (exact.length) return presentLookup(exact, rawQ, nowMs, false, candidateId)

  const isQr = literal.startsWith('V1:ENT_')
  const token = isQr ? rawQ.slice(7).trim() : rawQ
  const { phoneSuffix, codeCore } = isQr ? { phoneSuffix: '', codeCore: '' } : parsed
  const rows = sqlite
    .prepare(
      `${baseSelect} WHERE e.opaque_lookup_token = ? OR l.opaque_id = ?
       OR (? <> '' AND l.canonical_phone LIKE ?)
       OR (? <> '' AND e.code_mode = 'AUTO_GENERATED' AND instr(e.code, ?) > 0)
     ${byExpiry}`
    )
    .iterate(
      token,
      token,
      phoneSuffix,
      `%${phoneSuffix}`,
      codeCore,
      codeCore,
      nowMs
    ) as Iterable<LookupJoinedRow>
  return presentLookup(rows, rawQ, nowMs, false, candidateId)
}

function describeCandidate(row: LookupJoinedRow, nowMs: number) {
  const snap = safeJsonParse<Partial<FrozenTermsSnapshot>>(row.terms_snapshot_json, {})
  return {
    prizeNominal: snap.shortLabel || 'Подарок',
    codeSuffix: row.code.slice(-4),
    campaignName: row.campaign_name,
    expiresAtMsk: formatMskDateTimeRu(row.expires_at_ms),
    issuedAtMsk: formatMskDateTimeRu(row.issued_at_ms),
    phoneSuffix: row.canonical_phone?.slice(-4) ?? '',
    status: getEffectiveEntitlementStatus(row.status, row.expires_at_ms, nowMs),
  }
}

/** A choice is valid only if it still belongs to this search. Never send a list of full
 * patient records, even for a shared code with several matching phone suffixes. */
function presentLookup(
  found: Iterable<LookupJoinedRow>,
  query: string,
  nowMs: number,
  requirePhoneForStaticCode: boolean,
  candidateId?: string
) {
  const response = { query, testCodeRejected: false, requirePhoneForStaticCode }
  const candidates: Array<ReturnType<typeof describeCandidate> & { entitlementId: string }> = []
  const seen = new Map<string, string>()
  const ambiguous = new Set<string>()
  let selected: LookupJoinedRow | undefined
  let truncated = false
  for (const row of found) {
    const visible = describeCandidate(row, nowMs)
    if (candidates.length === LIST_LIMIT) {
      truncated = true
      const last = candidates[LIST_LIMIT - 1]!
      if (
        visible.expiresAtMsk !== last.expiresAtMsk ||
        (visible.status === 'ISSUED') !== (last.status === 'ISSUED')
      )
        break
    }
    // Compare only what the desk can see, including twins beyond the visible list.
    const key = JSON.stringify(visible)
    const previous = seen.get(key)
    if (previous) ambiguous.add(previous)
    if (truncated) continue
    const id = row.entitlement_id
    if (previous) ambiguous.add(id)
    else seen.set(key, id)
    candidates.push({ entitlementId: id, ...visible })
    if (!candidateId || candidateId === id) selected = row
  }
  if (candidates.length <= 1 || (candidateId && !ambiguous.has(candidateId))) {
    return { ...response, matches: selected ? [mapLookupRow(selected, nowMs)] : [] }
  }
  return {
    ...response,
    matches: [],
    candidates,
    ambiguousIds: [...ambiguous],
    ...(truncated ? { truncated: true } : {}),
  }
}

/**
 * A full card at the desk shows the guest's name and phone. Each one opened is logged by
 * certificate id, so access to contacts stays accountable without copying them into the log.
 */
export function recordLookupAccess(
  sqlite: SqliteClient,
  matches: ReadonlyArray<{ entitlementId: string }>,
  actor: { id: string; role: string }
) {
  if (!matches.length) return
  sqlite.transaction(() => {
    for (const match of matches) {
      writeAuditLog(sqlite, {
        category: 'ACCESS',
        action: 'REDEEM_LOOKUP_OPEN',
        actorUserId: actor.id,
        actorRole: actor.role,
        entityType: 'entitlement',
        entityId: match.entitlementId,
      })
    }
  })()
}
