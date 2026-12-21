import { publicReminderConsentSchema } from '../../../../../shared/schemas/public'
import { getSqlite } from '../../../../db/client'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { withdrawReminderConsent } from '../../../../utils/reminder-consent'
import { buildRecoveryCookieName } from '../../../../utils/recovery'

/**
 * The winner withdraws certificate reminders from the certificate itself (38-FZ Art. 18).
 * The browser proves it is the winner with the HttpOnly recovery cookie (A3): no phone or code
 * travels in the request. Origin is checked for every public mutation by the security middleware.
 */
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const slug = getRouterParam(event, 'slug')?.trim().toLowerCase()
  const body = await parseBodyOrThrow(event, publicReminderConsentSchema)
  const recoverySecret = slug ? getCookie(event, buildRecoveryCookieName(slug)) : undefined
  if (!slug || !recoverySecret || recoverySecret.length < 16) {
    throwApiError(event, {
      statusCode: 401,
      code: 'RECOVERY_REQUIRED',
      message: 'Откройте сертификат в том браузере, где получили подарок.',
    })
  }

  const result = withdrawReminderConsent(getSqlite(), {
    slug,
    recoverySecret,
    entitlementId: body.entitlementId,
  })
  if (!result.ok) {
    throwApiError(event, {
      statusCode: 410,
      code: 'RECOVERY_REVOKED',
      message: 'Сертификат больше недоступен в этом браузере.',
    })
  }
  return { remindersEnabled: false }
})
