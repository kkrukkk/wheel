import { generateOpaqueToken } from '../../../../utils/crypto'
import { buildRecoveryCookieName, pendingDrawToken } from '../../../../utils/recovery'
import { attemptSchema } from '../../../../../shared/schemas/public'
import { layoutVariant } from '../../../../utils/layout-comparison'
import { normalizePhoneToE164 } from '../../../../../shared/domain/phone'
import { getSqlite } from '../../../../db/client'
import { holdPrize, holdCookie } from '../../../../utils/spin-holds'
import { recordRejection } from '../../../../utils/journeys'
import { getAppEnv, isPublicOriginSecure } from '../../../../utils/env'
import {
  isSqliteBusy,
  parseBodyOrThrow,
  SERVICE_BUSY,
  throwApiError,
} from '../../../../utils/errors'
import { limitParticipation, checkParticipationProof } from '../../../../utils/participation-guard'
import { getClientIp } from '../../../../utils/client-ip'
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')!.toLowerCase()
  const env = getAppEnv()
  const ip = getClientIp(event)
  const body = await parseBodyOrThrow(event, attemptSchema)
  const cookie = holdCookie(slug)
  const token = getCookie(event, cookie)
  const pendingCookie = cookie + '_pending'
  const nonce = getCookie(event, pendingCookie)
  const pendingToken =
    nonce && body.journey ? pendingDrawToken(slug, body.revision, body.journey, nonce) : undefined
  const options = {
    httpOnly: true,
    secure: isPublicOriginSecure(env),
    sameSite: 'lax' as const,
    path: `/api/public/campaigns/${slug}`,
  }
  setResponseHeader(event, 'Cache-Control', 'no-store')
  if (body.action === 'restore' && !token && !pendingToken) {
    // A late restore can run just after /recovery exchanged this hold for a certificate.
    if (body.journey && !getCookie(event, buildRecoveryCookieName(slug)))
      setCookie(event, pendingCookie, generateOpaqueToken(32), { ...options, maxAge: 1800 })
    return null
  }
  limitParticipation(event, ip, body.action)
  if (body.action === 'draw') await checkParticipationProof(event, body)
  const phone = body.pdnConsent && body.phone ? normalizePhoneToE164(body.phone) : undefined
  if (body.phone !== undefined && !phone) {
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_PHONE',
      message: 'Проверьте номер телефона и подтвердите согласие на обработку данных.',
    })
  }
  let result: ReturnType<typeof holdPrize>
  try {
    result = holdPrize(getSqlite(), {
      slug,
      action: body.action,
      variant: layoutVariant(event, slug),
      revision: body.revision,
      token: token ?? pendingToken,
      pendingToken,
      phone: phone ?? undefined,
      journey: body.journey,
      untracked: body.untracked,
      answers: body.answers,
    })
  } catch (err) {
    if (isSqliteBusy(err)) throwApiError(event, SERVICE_BUSY)
    throw err
  }
  if (!result.ok) {
    if (body.action === 'restore') return null
    recordRejection(getSqlite(), slug, body.journey, result.code)
    throwApiError(event, { statusCode: 409, code: result.code, message: result.message })
  }
  if (nonce) deleteCookie(event, pendingCookie, options)
  const remainingMs = Math.max(0, result.prize.expiresAtMs - Date.now())
  setResponseHeader(event, 'X-Hold-Remaining-Ms', remainingMs)
  setCookie(event, cookie, result.token, {
    ...options,
    maxAge: Math.max(1, Math.ceil(remainingMs / 1000)),
  })
  return result.prize
})
