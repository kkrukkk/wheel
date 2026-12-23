import { enabledBots } from '../../../../../shared/domain/gift-delivery'
import { giftBot } from '../../../../utils/gift-bot-config'
import { randomUUID } from 'node:crypto'
import { sha256Hex } from '../../../../utils/crypto'
import { buildRecoveryCookieName } from '../../../../utils/recovery'
import { markJourney } from '../../../../utils/journeys'
import { layoutVariant } from '../../../../utils/layout-comparison'
import {
  parseCampaignConfigs,
  campaignRetentionDays,
  getClinicSettingsRow,
  issuanceWindow,
  type DbCampaignRow,
} from '../../../../utils/campaign-mapper'
import { hasAvailableStock } from '../../../../utils/spin-holds'
import { publicEventRequestSchema } from '../../../../../shared/schemas/public'
import { getSqlite } from '../../../../db/client'
import { getClientIp } from '../../../../utils/client-ip'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { checkPublicEventRateLimit } from '../../../../utils/rate-limit'

/**
 * Records non-PII client funnel events (wheel_open, wheel_spin, sqns_booking_click).
 * wheel_lead_submit is recorded exclusively server-side inside the atomic spin transaction (A16).
 */
export default defineEventHandler(async (event) => {
  const slug = getRouterParam(event, 'slug')?.trim().toLowerCase()
  if (!slug) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }

  const body = await parseBodyOrThrow(event, publicEventRequestSchema)

  // Over the limit the event is dropped quietly: the visitor's page must never notice.
  if (!checkPublicEventRateLimit(getClientIp(event))) {
    setResponseStatus(event, 204)
    return null
  }

  const sqlite = getSqlite()
  const campaign = sqlite
    .prepare("SELECT * FROM campaigns WHERE slug = ? AND status != 'DRAFT'")
    .get(slug) as DbCampaignRow | undefined

  if (!campaign) {
    setResponseStatus(event, 204)
    return null
  }

  const now = Date.now()
  // A previously issued certificate remains usable after the draw closes.
  if (
    ['wheel_open', 'form_focus', 'form_start', 'form_error'].includes(body.eventType) &&
    (campaign.status !== 'ACTIVE' ||
      issuanceWindow(campaign, now) !== 'open' ||
      (body.revision !== undefined && campaign.offer_revision !== body.revision) ||
      campaignRetentionDays(campaign, now) > getClinicSettingsRow(sqlite).data_retention_days ||
      !hasAvailableStock(sqlite, campaign.id) ||
      (parseCampaignConfigs(campaign).appearance.giftMethod === 'messengers' &&
        !enabledBots('messengers').some((channel) => giftBot(channel))))
  ) {
    setResponseStatus(event, 204)
    return null
  }
  if (body.journey || body.eventType === 'wheel_open') {
    const steps = {
      wheel_open: 'open',
      form_focus: 'focus',
      form_start: 'input',
      form_error: 'error',
      wheel_landed: 'landed',
      certificate_shown: 'shown',
      certificate_download: 'download',
      code_copied: 'copy',
      sqns_booking_click: 'click',
      // A call from the certificate is the same step to a visit as the booking page.
      clinic_call: 'click',
    } as const
    const recovered = getCookie(event, buildRecoveryCookieName(slug))
    if (body.eventType !== 'wheel_spin')
      markJourney(
        sqlite,
        campaign,
        body.journey ?? randomUUID(),
        now,
        steps[body.eventType],
        undefined,
        {
          untracked: !body.journey || body.untracked,
          errorKind: body.errorKind,
          variant: layoutVariant(event, slug),
          compact: body.compact,
          recoveryHash: recovered ? sha256Hex(recovered) : undefined,
        }
      )
  }
  if (!['wheel_open', 'wheel_spin', 'sqns_booking_click'].includes(body.eventType)) {
    setResponseStatus(event, 204)
    return null
  }
  sqlite
    .prepare(
      `INSERT INTO campaign_events
         (campaign_id, event_type, device_type, ready_ms, created_at_ms)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(campaign.id, body.eventType, body.deviceType ?? null, body.readyMs ?? null, now)

  setResponseStatus(event, 204)
  return null
})
