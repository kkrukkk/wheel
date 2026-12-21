import { giftLinkSchema } from '../../../../../shared/schemas/public'
import { getSqlite } from '../../../../db/client'
import { getClientIp } from '../../../../utils/client-ip'
import { isPublicOriginSecure } from '../../../../utils/env'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { giftBot } from '../../../../utils/gift-bot-config'
import { createGiftLink } from '../../../../utils/gift-claims'
import { limitParticipation, checkParticipationProof } from '../../../../utils/participation-guard'
import { chatCookie, holdCookie } from '../../../../utils/spin-holds'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const slug = getRouterParam(event, 'slug')!.toLowerCase()
  limitParticipation(event, getClientIp(event), 'gift-link')
  const body = await parseBodyOrThrow(event, giftLinkSchema)
  await checkParticipationProof(event, body)
  const bot = giftBot(body.channel)
  if (!bot)
    throwApiError(event, {
      statusCode: 503,
      code: 'BOT_UNAVAILABLE',
      message: 'Бот временно недоступен. Попробуйте позже.',
    })
  const token = getCookie(event, holdCookie(slug))
  const url = token && createGiftLink(getSqlite(), slug, token, body, bot)
  if (!url)
    throwApiError(event, {
      statusCode: 409,
      code: 'HOLD_EXPIRED',
      message: 'Бронь истекла или условия изменились. Попробуйте снова.',
    })
  // The browser returns from the chat later, possibly after a reload or a new spin that
  // replaces the hold cookie. Keep a copy of the claimed reservation token for recovery.
  setCookie(event, chatCookie(slug), token, {
    httpOnly: true,
    secure: isPublicOriginSecure(),
    sameSite: 'lax',
    path: `/api/public/campaigns/${slug}`,
    maxAge: 86400,
  })
  return { url }
})
