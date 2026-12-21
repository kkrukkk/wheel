import { getSqlite } from '../../../db/client'
import { requireStaff } from '../../../utils/staff-guard'
import type { CampaignStatus } from '../../../../shared/constants/domain'

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const rows = getSqlite()
    .prepare(
      'SELECT id, status, slug, name FROM campaigns ORDER BY is_archived, updated_at_ms DESC, id'
    )
    .all() as Array<{ id: string; status: CampaignStatus; slug: string; name: string }>
  return { campaigns: rows.map(({ id, status, ...live }) => ({ id, status, live })) }
})
