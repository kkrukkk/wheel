import { PRIZE_HOLD_MS } from '../../../../../shared/constants/domain'
import { getSqlite } from '../../../../db/client'
import {
  buildEntitlementViewDTO,
  safeJsonParse,
  type DbCampaignRow,
  type DbEntitlementRow,
} from '../../../../utils/campaign-mapper'
import { sha256Hex } from '../../../../utils/crypto'
import { getAppEnv, isPublicOriginSecure } from '../../../../utils/env'
import { throwApiError } from '../../../../utils/errors'
import {
  buildRecoveryCookieName,
  buildRecoveryHintCookieName,
  heldRecoveryCredential,
  setRecoveryCookies,
} from '../../../../utils/recovery'
import { chatCookie, holdCookie } from '../../../../utils/spin-holds'

/**
 * Bounded, revocable zero-PII session recovery (INV-5.2, A3).
 * Reads STRICTLY from the HttpOnly path-scoped cookie (never query strings!).
 * Returns:
 * - 200 EntitlementViewDTO when active/redeemed/expired
 * - 204 when this browser holds no usable recovery cookie (every first visit: not an error)
 * - 404 (+ clears cookie) when the cookie is past its recovery TTL
 * - 410 Gone (+ clears cookie) when the token is unknown, VOIDED or 152-FZ erased
 */
export default defineEventHandler((event) => {
  const slug = getRouterParam(event, 'slug')?.trim().toLowerCase()
  if (!slug) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }

  setResponseHeader(event, 'Cache-Control', 'no-store')

  const env = getAppEnv()
  const isSecure = isPublicOriginSecure(env)
  const cookieName = buildRecoveryCookieName(slug)
  const hintCookieName = buildRecoveryHintCookieName(slug)
  const clearHintCookie = () => {
    deleteCookie(event, hintCookieName, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: `/c/${slug}`,
    })
  }
  // A malformed recovery cookie is treated as absent, as before.
  const raw = getCookie(event, cookieName)
  const cookie = raw && raw.length >= 16 ? raw : undefined
  const hold = !cookie ? getCookie(event, holdCookie(slug)) : undefined
  const chat = !cookie ? getCookie(event, chatCookie(slug)) : undefined
  if (!cookie && !hold && !chat) {
    clearHintCookie()
    setResponseStatus(event, 204)
    return null
  }

  const sqlite = getSqlite()
  const campaign = sqlite.prepare('SELECT id, slug FROM campaigns WHERE slug = ?').get(slug) as
    DbCampaignRow | undefined

  if (!campaign) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }

  const cookiePath = `/api/public/campaigns/${slug}`
  const clearCookie = () => {
    deleteCookie(event, cookieName, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      path: cookiePath,
    })
    if (chat) deleteCookie(event, chatCookie(slug), { path: cookiePath })
    clearHintCookie()
  }

  type RecoveryRow = DbEntitlementRow & {
    recovery_expires_at_ms: number | null
    lead_erased_at_ms: number | null
  }
  const lookup = (secret: string) =>
    sqlite
      .prepare(
        `SELECT e.*, l.erased_at_ms AS lead_erased_at_ms, l.marketing_consent AS lead_marketing_consent
       FROM entitlements e
       JOIN leads l ON l.id = e.lead_id
       WHERE e.campaign_id = ? AND e.recovery_token_hash = ?`
      )
      .get(campaign!.id, sha256Hex(secret)) as RecoveryRow | undefined

  const nowMs = Date.now()
  let recoverySecret = cookie
  let row = cookie ? lookup(cookie) : undefined
  let fromReservation = false
  if (!cookie) {
    // A normal, unclaimed hold has no certificate. Leave it untouched for /attempt restore.
    // A gift issued in a messenger reaches this browser only through the reservation it was
    // claimed for. The chat cookie keeps that reservation token after a reload or a new spin.
    for (const token of [hold, chat]) {
      if (!token) continue
      const secret = heldRecoveryCredential(slug, token)
      const found = lookup(secret)
      if (!found) continue
      const channel = safeJsonParse<{ giftChannel?: string }>(
        found.terms_snapshot_json,
        {}
      ).giftChannel
      const fromBot = channel === 'telegram' || channel === 'max'
      if (fromBot || (token === hold && nowMs < found.created_at_ms + PRIZE_HOLD_MS)) {
        recoverySecret = secret
        row = found
        fromReservation = true
        break
      }
    }
    if (!row) {
      // The browser may return from a chat before the bot confirms the current hold.
      if (chat && chat === hold) setResponseHeader(event, 'Retry-After', 3)
      clearHintCookie()
      setResponseStatus(event, 204)
      return null
    }
  }
  if (!row || !recoverySecret) {
    // A present but unknown token was nulled by VOID / 152-FZ erasure (A3): 410 + clear cookie.
    clearCookie()
    throwApiError(event, {
      statusCode: 410,
      code: 'RECOVERY_REVOKED',
      message: 'Сохранённый доступ к сертификату аннулирован или устарел.',
    })
  }

  if (row.status === 'VOIDED' || row.lead_erased_at_ms !== null) {
    clearCookie()
    throwApiError(event, {
      statusCode: 410,
      code: 'ENTITLEMENT_REVOKED',
      message: 'Сертификат аннулирован и больше недоступен.',
    })
  }

  if (row.recovery_expires_at_ms === null || nowMs >= row.recovery_expires_at_ms) {
    clearCookie()
    throwApiError(event, {
      statusCode: 404,
      code: 'RECOVERY_EXPIRED',
      message: 'Срок хранения сертификата в браузере истёк.',
    })
  }

  const remainingSec = Math.ceil((row.recovery_expires_at_ms - nowMs) / 1000)
  if (fromReservation) {
    if (hold && recoverySecret === heldRecoveryCredential(slug, hold))
      deleteCookie(event, holdCookie(slug), { path: cookiePath })
    if (chat) deleteCookie(event, chatCookie(slug), { path: cookiePath })
  }
  setRecoveryCookies(event, slug, remainingSec, fromReservation ? recoverySecret : undefined)

  return {
    entitlement: buildEntitlementViewDTO(row, nowMs),
  }
})
