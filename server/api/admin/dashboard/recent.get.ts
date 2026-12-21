import { getSqlite } from '../../../db/client'
import { requireStaff } from '../../../utils/staff-guard'

/**
 * In-app operational resilience panel (A6):
 * Low-stock flags and failed Telegram deliveries visible directly in /admin.
 */
export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const sqlite = getSqlite()

  const lowStock = sqlite
    .prepare(
      `SELECT c.id AS campaignId, c.name AS campaignName
       FROM campaign_sectors s
       JOIN campaigns c ON c.id = s.campaign_id
       WHERE c.status IN ('ACTIVE', 'PAUSED')
         AND s.status = 'ACTIVE'
         AND s.stock_cap IS NOT NULL
         AND (s.stock_cap - s.issued_count) <= s.low_stock_threshold
       GROUP BY c.id ORDER BY min(s.stock_cap - s.issued_count), c.id`
    )
    .all() as Array<{ campaignId: string; campaignName: string }>

  const hasFailedDeliveries = !!sqlite
    .prepare(
      `SELECT 1 FROM telegram_deliveries td
    JOIN leads l ON l.id=td.lead_id
    WHERE td.status='FAILED' AND l.erased_at_ms IS NULL LIMIT 1`
    )
    .get()
  return { lowStock, hasFailedDeliveries }
})
