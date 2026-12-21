import { getSqlite } from '../../../../db/client'
import { buildRecoveryCookieName } from '../../../../utils/recovery'
import { sha256Hex } from '../../../../utils/crypto'
import { z } from 'zod'
import { loadPublishedCampaign } from '../../../../utils/public-campaign'
import { parseCampaignConfigs } from '../../../../utils/campaign-mapper'
import { throwApiError } from '../../../../utils/errors'

const documentQuery = z.object({
  kind: z.enum(['pdn', 'rules']),
  certificate: z.literal('1').optional(),
  revision: z.coerce.number().int().positive(),
})

/** Serve only the requested public text, and only for the revision the guest is reading. */
export default defineEventHandler((event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const query = documentQuery.safeParse(getQuery(event))
  if (!query.success) {
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_DOCUMENT',
      message: 'Проверьте ссылку на документ.',
    })
  }
  const { campaign } = loadPublishedCampaign(event)
  if (query.data.certificate) {
    // An issued certificate refers to its own immutable edition, even after republishing.
    const secret = getCookie(event, buildRecoveryCookieName(campaign.slug))
    const row =
      secret &&
      query.data.kind === 'rules' &&
      (getSqlite()
        .prepare(
          `SELECT json_extract(p.content_json, '$.rulesDocument') AS text
       FROM entitlements e
       JOIN leads l ON l.id=e.lead_id
       JOIN policy_editions p ON p.sha256=json_extract(e.terms_snapshot_json,'$.rulesSha256')
       WHERE e.campaign_id=? AND e.recovery_token_hash=? AND e.recovery_expires_at_ms>?
         AND e.status!='VOIDED' AND l.erased_at_ms IS NULL`
        )
        .get(campaign.id, sha256Hex(secret), Date.now()) as { text?: string } | undefined)
    if (!row || !row.text)
      throwApiError(event, {
        statusCode: 404,
        code: 'DOCUMENT_NOT_FOUND',
        message: 'Откройте документ на сайте клиники.',
      })
    return { text: row.text }
  }
  if (campaign.offer_revision !== query.data.revision) {
    throwApiError(event, {
      statusCode: 409,
      code: 'OFFER_CHANGED',
      message: 'Условия акции изменились. Обновите страницу.',
    })
  }
  const { valid, legal } = parseCampaignConfigs(campaign)
  const text = query.data.kind === 'pdn' ? legal.pdnDocument : legal.rulesUrl && legal.rulesDocument
  if (!valid || !text)
    throwApiError(event, {
      statusCode: 404,
      code: 'DOCUMENT_NOT_FOUND',
      message: 'Откройте документ на сайте клиники.',
    })
  return { text }
})
