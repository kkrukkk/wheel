import { z } from 'zod'
import { eventInvitation } from '../../../../../shared/domain/calendar'
import { publishedEvent } from '../../../../utils/campaign-service'
import { sendCalendar } from '../../../../utils/calendar'
import { getAppEnv } from '../../../../utils/env'
import { throwApiError } from '../../../../utils/errors'
import { loadPublishedCampaign } from '../../../../utils/public-campaign'

const eventQuery = z.object({ revision: z.coerce.number().int().positive() })

/**
 * The event as it was published in the edition the guest holds a ticket for. The address names the
 * edition, not the certificate: a calendar app opens it without cookies and learns nothing private.
 */
export default defineEventHandler((event) => {
  const query = eventQuery.safeParse(getQuery(event))
  const { sqlite, campaign } = loadPublishedCampaign(event)
  const found = query.success && publishedEvent(sqlite, campaign, query.data.revision)
  if (!found)
    throwApiError(event, {
      statusCode: 404,
      code: 'EVENT_NOT_FOUND',
      message: 'Мероприятие не найдено.',
    })
  const env = getAppEnv()
  return sendCalendar(
    event,
    eventInvitation({
      ...found,
      slug: campaign.slug,
      now: Date.now(),
      pageUrl: `${env.PUBLIC_APP_ORIGIN}/c/${campaign.slug}`,
      phone: env.NUXT_PUBLIC_CLINIC_PHONE,
    })
  )
})
