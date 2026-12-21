import { z } from 'zod'
import { parseBodyOrThrow } from '../../utils/errors'
import { formatMskDateTimeRu } from '../../../shared/domain/msk'
import { getSqlite } from '../../db/client'
import { REDEMPTION_NOTES } from '../../../shared/constants/domain'
import { requireStaff } from '../../utils/staff-guard'

const auditFilters = z.object({
  category: z.enum(['CONFIG', 'ENTITLEMENT', 'ACCESS', 'AUTH']).optional(),
  search: z.string().trim().max(200).optional(),
  limit: z.number().int().min(10).max(1000).default(80),
})

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const { category, search, limit } = await parseBodyOrThrow(event, auditFilters)

  const where = ['1 = 1']
  const params: unknown[] = []

  if (category) {
    where.push('a.category = ?')
    params.push(category)
  }
  if (search) {
    const term = search.toLocaleLowerCase('ru-RU')
    where.push(
      `(instr(ulower(a.action), ?) OR instr(ulower(a.entity_id), ?) OR instr(ulower(COALESCE(a.reason, '')), ?)
        OR instr(ulower(COALESCE(u.name, '')), ?) OR instr(ulower(COALESCE(c.name, ec.name, tu.name, '')), ?)
        OR instr(ulower(COALESCE(e.code, '')), ?))`
    )
    params.push(term, term, term, term, term, term)
  }

  const rows = getSqlite()
    .prepare(
      `SELECT a.id, a.category, a.action, a.actor_user_id, a.actor_role, a.entity_type, a.entity_id,
              a.reason, a.created_at_ms, u.name AS actor_name,
              CASE WHEN a.action = 'REDEEMED' AND a.created_at_ms = e.redeemed_at_ms
                THEN e.redemption_note END AS redemption_note,
              c.name AS campaign_name, ec.name AS certificate_campaign, e.code AS certificate_code,
              tu.name AS staff_name
       FROM audit_logs a
       LEFT JOIN user u ON u.id = a.actor_user_id
       -- What the entry is about, by name. Never a guest's contact: leads stay unnamed (A6).
       LEFT JOIN campaigns c ON a.entity_type = 'campaign' AND c.id = a.entity_id
       LEFT JOIN entitlements e ON a.entity_type = 'entitlement' AND e.id = a.entity_id
       LEFT JOIN campaigns ec ON ec.id = e.campaign_id
       LEFT JOIN user tu ON a.entity_type = 'user' AND tu.id = a.entity_id
       WHERE ${where.join(' AND ')}
       ORDER BY a.id DESC
       LIMIT ?`
    )
    .all(...params, limit) as Array<{
    id: number
    category: 'CONFIG' | 'ENTITLEMENT' | 'ACCESS' | 'AUTH'
    action: string
    actor_user_id: string | null
    actor_role: string | null
    entity_type: string
    entity_id: string
    reason: string | null
    redemption_note: string | null
    created_at_ms: number
    actor_name: string | null
    campaign_name: string | null
    certificate_campaign: string | null
    certificate_code: string | null
    staff_name: string | null
  }>

  return {
    entries: rows.map((r) => ({
      id: r.id,
      category: r.category,
      action: r.action,
      actorName: r.actor_name || 'Система',
      actorRole: r.actor_role || 'system',
      entityType: r.entity_type,
      entityId: r.entity_id,
      entityLabel:
        r.campaign_name ??
        (r.certificate_code ? '…' + r.certificate_code.slice(-4) : r.staff_name) ??
        '',
      campaignName: r.certificate_campaign,
      ownAccount: r.entity_type === 'user' && r.actor_user_id === r.entity_id,
      // The preset note belongs to the current redemption only. Never copy it into the immutable log.
      reason: r.reason || REDEMPTION_NOTES.find((note) => note === r.redemption_note) || '',
      timestampMsk: formatMskDateTimeRu(r.created_at_ms),
    })),
  }
})
