import { getEffectiveEntitlementStatus } from '../../shared/domain/entitlement-state'
import { formatPhoneDisplay } from '../../shared/domain/phone'
import type { SqliteClient } from '../db/client'
import type { DbEntitlementRow } from './campaign-mapper'
import { sha256Hex } from './crypto'

/** The deletion must cover precisely the records and states the operator reviewed. */
export function getErasurePreview(
  sqlite: SqliteClient,
  canonicalPhone: string,
  nowMs = Date.now()
) {
  const rows = sqlite
    .prepare(
      `SELECT l.id, l.opaque_id, l.display_name, c.name AS campaign_name,
              e.code, e.status, e.expires_at_ms
       FROM leads l
       JOIN campaigns c ON c.id = l.campaign_id
       JOIN entitlements e ON e.lead_id = l.id
       WHERE l.canonical_phone = ? AND l.erased_at_ms IS NULL
       ORDER BY l.created_at_ms DESC, l.id`
    )
    .all(canonicalPhone) as Array<{
    id: string
    opaque_id: string
    display_name: string | null
    campaign_name: string
    code: string
    status: DbEntitlementRow['status']
    expires_at_ms: number
  }>

  const matches = rows.map((r) => ({
    opaqueId: r.opaque_id,
    customerName: r.display_name || 'Без имени',
    campaignName: r.campaign_name,
    code: r.code,
    status: getEffectiveEntitlementStatus(r.status, r.expires_at_ms, nowMs),
  }))
  const revision = rows.map((row, index) => [row.id, row.expires_at_ms, matches[index]!.status])
  return {
    leadIds: rows.map((row) => row.id),
    preview: {
      canonicalPhone,
      phoneFormatted: formatPhoneDisplay(canonicalPhone),
      matches,
      activeEntitlementCount: matches.filter((m) => m.status === 'ISSUED').length,
      previewRevision: sha256Hex(JSON.stringify(revision)),
    },
  }
}
