import { extendEntitlementSchema } from '../../../../../shared/schemas/admin'
import { getSqlite } from '../../../../db/client'
import { extendEntitlementAtomic } from '../../../../utils/entitlement-service'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id')
  if (!id) {
    throwApiError(event, {
      statusCode: 404,
      code: 'ENTITLEMENT_NOT_FOUND',
      message: 'Сертификат не найден.',
    })
  }

  const body = await parseBodyOrThrow(event, extendEntitlementSchema)
  const result = extendEntitlementAtomic(getSqlite(), {
    entitlementId: id,
    newExpiresDate: body.newExpiresDate,
    reason: body.reason,
    actorUserId: user.id,
    actorRole: user.role,
  })

  if (!result.ok) {
    throwApiError(event, {
      statusCode: result.statusCode,
      code: result.code,
      message: result.message,
    })
  }

  return {
    ok: true,
    expiresAtMs: result.expiresAtMs,
    expiresAtMsk: result.expiresAtMsk,
  }
})
