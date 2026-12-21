import { getSqlite } from '../../../../db/client'
import { writeAuditLog } from '../../../../utils/audit'
import { loadAdminCampaignDetail } from '../../../../utils/campaign-service'
import { z } from 'zod'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id')
  if (!id) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }

  const sqlite = getSqlite()
  const nowMs = Date.now()
  const { editRevision } = await parseBodyOrThrow(
    event,
    z.strictObject({ editRevision: z.number().int().positive() })
  )
  return sqlite
    .transaction(() => {
      const res = sqlite
        .prepare(
          `UPDATE campaigns SET pending_draft_json=NULL, edit_revision=edit_revision+1, updated_at_ms=? WHERE id=? AND edit_revision=? AND pending_draft_json IS NOT NULL`
        )
        .run(nowMs, id, editRevision)
      if (!res.changes)
        throwApiError(event, {
          statusCode: 409,
          code: 'STALE_REVISION',
          message: 'Черновик изменился. Обновите страницу и сравните правки.',
        })
      writeAuditLog(sqlite, {
        category: 'CONFIG',
        action: 'CAMPAIGN_DRAFT_DISCARD',
        actorUserId: user.id,
        actorRole: user.role,
        entityType: 'campaign',
        entityId: id,
        createdAtMs: nowMs,
      })

      return {
        campaign: loadAdminCampaignDetail(sqlite, id),
      }
    })
    .immediate()
})
