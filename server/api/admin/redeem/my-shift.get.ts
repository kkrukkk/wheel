import { formatMskDateTimeRu } from '../../../../shared/domain/msk'
import { getSqlite } from '../../../db/client'
import { safeJsonParse, type FrozenTermsSnapshot } from '../../../utils/campaign-mapper'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer', 'reception'] })
  const sinceMs = Date.now() - 16 * 60 * 60 * 1000 // 16-hour shift window

  const rows = getSqlite()
    .prepare(
      `SELECT
         e.id AS entitlement_id,
         l.opaque_id AS lead_opaque_id,
         e.code,
         e.terms_snapshot_json,
         e.redeemed_at_ms,
         e.redemption_note,
         l.display_name AS customer_name,
         c.name AS campaign_name,
         u.name AS redeemed_by_name
       FROM entitlements e
       JOIN leads l ON l.id = e.lead_id
       JOIN campaigns c ON c.id = e.campaign_id
       LEFT JOIN user u ON u.id = e.redeemed_by_user_id
       WHERE e.status = 'REDEEMED'
         AND e.redeemed_by_user_id = ?
         AND e.redeemed_at_ms >= ?
       ORDER BY e.redeemed_at_ms DESC
       LIMIT 50`
    )
    .all(user.id, sinceMs) as Array<{
    entitlement_id: string
    lead_opaque_id: string
    code: string
    terms_snapshot_json: string
    redeemed_at_ms: number
    redemption_note: string | null
    customer_name: string | null
    campaign_name: string
    redeemed_by_name: string | null
  }>

  return {
    items: rows.map((r) => {
      const snap = safeJsonParse<Partial<FrozenTermsSnapshot>>(r.terms_snapshot_json, {})
      return {
        entitlementId: r.entitlement_id,
        leadOpaqueId: r.lead_opaque_id,
        code: r.code,
        prizeNominal: snap.shortLabel || 'Подарок',
        prizeTitle: snap.fullTitle || '',
        customerName: r.customer_name || 'Без имени',
        campaignName: r.campaign_name,
        redeemedAtMsk: formatMskDateTimeRu(r.redeemed_at_ms),
        redeemedBy: r.redeemed_by_name || user.name,
        note: r.redemption_note || '',
      }
    }),
  }
})
