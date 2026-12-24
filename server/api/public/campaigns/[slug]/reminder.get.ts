import { z } from 'zod'
import { certificateReminder } from '../../../../../shared/domain/calendar'
import { DAY_MS, mskDateEndInclusiveMs } from '../../../../../shared/domain/msk'
import { sendCalendar } from '../../../../utils/calendar'
import { getAppEnv } from '../../../../utils/env'
import { throwApiError } from '../../../../utils/errors'
import { loadPublishedCampaign } from '../../../../utils/public-campaign'

const reminderQuery = z.object({ until: z.iso.date() })

/**
 * A calendar file for the last day of a certificate. A calendar app may open the address again
 * without the browser's cookies, so the file depends on the date alone and says nothing private.
 */
export default defineEventHandler((event) => {
  const query = reminderQuery.safeParse(getQuery(event))
  const { campaign } = loadPublishedCampaign(event)
  const env = getAppEnv()
  const now = Date.now()
  const expiresAtMs = query.success ? mskDateEndInclusiveMs(query.data.until) : 0
  const file =
    expiresAtMs < now + 1000 * DAY_MS &&
    certificateReminder({
      slug: campaign.slug,
      expiresAtMs,
      now,
      pageUrl: `${env.PUBLIC_APP_ORIGIN}/c/${campaign.slug}`,
      phone: env.NUXT_PUBLIC_CLINIC_PHONE,
    })
  if (!file)
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_DATE',
      message: 'Срок сертификата слишком близко для напоминания.',
    })
  return sendCalendar(event, file)
})
