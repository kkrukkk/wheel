import type { H3Event } from 'h3'
import { verifyAltchaPayload } from './altcha'
import { getAppEnv } from './env'
import { throwApiError } from './errors'
import { checkSpinIpRateLimit } from './rate-limit'

/** Retrieving a hold or replacing it must not consume the guest's quota for claiming it. */
export function limitParticipation(
  event: H3Event,
  ip: string,
  action: 'draw' | 'restore' | 'respin' | 'spin' | 'gift-link'
) {
  const env = getAppEnv()
  const limit = checkSpinIpRateLimit(
    action + ':' + ip,
    env.SPIN_RATE_LIMIT_PER_HOUR_PER_IP,
    Date.now(),
    env.SPIN_RATE_LIMIT_PER_30S_PER_IP
  )
  if (limit.allowed) return
  setResponseHeader(event, 'Retry-After', limit.retryAfterSec)
  throwApiError(event, {
    statusCode: 429,
    code: 'RATE_LIMITED',
    message: 'Слишком много попыток с вашего подключения. Пожалуйста, повторите чуть позже.',
  })
}

export async function checkParticipationProof(
  event: H3Event,
  body: { companyWebsite: string; altchaPayload?: string }
) {
  if (body.companyWebsite.trim()) {
    throwApiError(event, {
      statusCode: 400,
      code: 'BOT_DETECTED',
      message: 'Не удалось обработать запрос. Обновите страницу и попробуйте снова.',
    })
  }
  if (
    getAppEnv().ALTCHA_ENABLED &&
    (!body.altchaPayload || !(await verifyAltchaPayload(body.altchaPayload)))
  ) {
    throwApiError(event, {
      statusCode: 400,
      code: 'ALTCHA_REQUIRED',
      message: 'Не пройдена проверка защиты от автоматических запросов. Попробуйте ещё раз.',
    })
  }
}
