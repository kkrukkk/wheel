import { redeemEntitlementSchema } from '../../../../../shared/schemas/admin'
import { getSqlite } from '../../../../db/client'
import { redeemEntitlementAtomic } from '../../../../utils/entitlement-service'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, {
    roles: ['admin_marketer', 'reception'],
  })
  const id = getRouterParam(event, 'id')
  if (!id) {
    throwApiError(event, {
      statusCode: 404,
      code: 'ENTITLEMENT_NOT_FOUND',
      message: 'Сертификат не найден.',
    })
  }

  const body = await parseBodyOrThrow(event, redeemEntitlementSchema)
  const result = redeemEntitlementAtomic(getSqlite(), {
    entitlementId: id,
    actorUserId: user.id,
    actorRole: user.role,
    note: body.note,
  })

  if (!result.ok) {
    throwApiError(event, {
      statusCode: result.statusCode,
      code: result.code,
      message: result.message,
      details: result.details,
    })
  }

  return {
    ok: true,
    status: 'REDEEMED',
    redeemedAtMs: result.redeemedAtMs,
    redeemedAtMsk: result.redeemedAtMsk,
    redeemedBy: user.name,
  }
})
