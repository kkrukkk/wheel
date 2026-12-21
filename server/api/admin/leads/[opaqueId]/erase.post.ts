import { getSqlite } from '../../../../db/client'
import { eraseLeadsPiiAtomic } from '../../../../utils/entitlement-service'
import { throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const opaqueId = getRouterParam(event, 'opaqueId')
  const sqlite = getSqlite()

  const lead = sqlite.prepare('SELECT id FROM leads WHERE opaque_id = ?').get(opaqueId) as
    { id: string } | undefined

  if (!lead) {
    throwApiError(event, { statusCode: 404, code: 'LEAD_NOT_FOUND', message: 'Заявка не найдена.' })
  }

  const result = eraseLeadsPiiAtomic(sqlite, {
    leadIds: [lead.id],
    actorUserId: user.id,
    actorRole: user.role,
  })

  return { ok: true, ...result }
})
