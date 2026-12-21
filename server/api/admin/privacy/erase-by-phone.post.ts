import { dsarEraseByPhoneSchema } from '../../../../shared/schemas/admin'
import { getSqlite } from '../../../db/client'
import { eraseLeadsPiiAtomic } from '../../../utils/entitlement-service'
import { getErasurePreview } from '../../../utils/erasure-preview'
import { parseBodyOrThrow, throwApiError } from '../../../utils/errors'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const body = await parseBodyOrThrow(event, dsarEraseByPhoneSchema)
  const sqlite = getSqlite()
  const result = sqlite
    .transaction(() => {
      const { leadIds, preview } = getErasurePreview(sqlite, body.phone)
      if (!leadIds.length || body.previewRevision !== preview.previewRevision) {
        throwApiError(event, {
          statusCode: 409,
          code: 'ERASURE_PREVIEW_CHANGED',
          message:
            'Заявки или сертификаты изменились. Проверьте обновлённый список перед удалением.',
        })
      }
      return eraseLeadsPiiAtomic(sqlite, {
        leadIds,
        actorUserId: user.id,
        actorRole: user.role,
      })
    })
    .immediate()

  return { ok: true, ...result }
})
