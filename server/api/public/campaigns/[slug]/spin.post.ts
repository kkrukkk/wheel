import { layoutVariant } from '../../../../utils/layout-comparison'
import { holdCookie } from '../../../../utils/spin-holds'
import { recordRejection } from '../../../../utils/journeys'
import { normalizePhoneToE164 } from '../../../../../shared/domain/phone'
import { publicSpinRequestSchema } from '../../../../../shared/schemas/public'
import { getSqlite } from '../../../../db/client'
import { getClientIp } from '../../../../utils/client-ip'
import { getAppEnv } from '../../../../utils/env'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { limitParticipation, checkParticipationProof } from '../../../../utils/participation-guard'
import { setRecoveryCookies } from '../../../../utils/recovery'
import { executeAtomicSpin } from '../../../../utils/spin-engine'

export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')?.trim().toLowerCase()
  if (!slug) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }

  const env = getAppEnv()
  const clientIp = getClientIp(event)
  const userAgent = getRequestHeader(event, 'user-agent') || ''

  limitParticipation(event, clientIp, 'spin')
  const body = await parseBodyOrThrow(event, publicSpinRequestSchema)
  await checkParticipationProof(event, body)

  const canonicalPhone = normalizePhoneToE164(body.phone)
  if (!canonicalPhone) {
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_PHONE',
      message: 'Введите корректный номер телефона (например, +7 999 123-45-67).',
    })
  }

  // Campaign-specific validation follows idempotency lookup inside the transaction.
  const sqlite = getSqlite()
  const result = executeAtomicSpin(
    sqlite,
    {
      campaignSlug: slug,
      variant: layoutVariant(event, slug),
      revision: body.revision,
      journey: body.journey,
      untracked: body.untracked,
      token: getCookie(event, holdCookie(slug)),
      selection: body.selection,
      idempotencyKey: body.idempotencyKey,
      canonicalPhone,
      submittedFields: {
        name: body.name,
        email: body.email,
        messenger: body.messenger,
        visit_type: body.visitType,
      },
      pdnConsent: true,
      attribution: body.attribution,
      clientIp,
      userAgent,
    },
    { appOrigin: env.ADMIN_APP_ORIGIN }
  )

  if (!result.ok) {
    recordRejection(sqlite, slug, body.journey, result.code)
    throwApiError(event, {
      statusCode: result.statusCode,
      code: result.code,
      message: result.message,
    })
  }

  deleteCookie(event, holdCookie(slug), { path: `/api/public/campaigns/${slug}` })
  if (result.recoverySecret) {
    setRecoveryCookies(event, slug, result.recoveryMaxAgeSec, result.recoverySecret)
  }

  setResponseHeader(event, 'Cache-Control', 'no-store')

  return {
    replayed: result.replayed,
    winningSectorId: result.winningSectorId,
    landingOffsetRatio: result.landingOffsetRatio,
    entitlement: result.entitlement,
  }
})
