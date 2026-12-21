import type { H3Event } from 'h3'
import { enabledBots } from '../../shared/domain/gift-delivery'
import { giftBot } from './gift-bot-config'
import { buildPublicCampaignDTO, getClinicSettingsRow } from './campaign-mapper'
import { getSqlite, type SqliteClient } from '../db/client'
import type { DbCampaignRow, DbSectorRow } from './campaign-mapper'
import { throwApiError } from './errors'

/** The link cover and the guest page both read the live version. Never send these rows to a client. */
export function loadPublishedCampaign(event: H3Event) {
  const slug = getRouterParam(event, 'slug')?.trim().toLowerCase()
  if (!slug) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }

  const sqlite = getSqlite()
  const campaign = sqlite.prepare('SELECT * FROM campaigns WHERE slug = ?').get(slug) as
    DbCampaignRow | undefined

  if (!campaign || campaign.status === 'DRAFT') {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена или ещё не опубликована.',
    })
  }

  return { sqlite, campaign, sectors: readSectors(sqlite, campaign.id) }
}

function readSectors(sqlite: SqliteClient, id: string) {
  return sqlite
    .prepare('SELECT * FROM campaign_sectors WHERE campaign_id = ? ORDER BY display_order ASC')
    .all(id) as DbSectorRow[]
}

export function guestCampaign(...args: Parameters<typeof buildPublicCampaignDTO>) {
  const dto = buildPublicCampaignDTO(...args)
  if (dto.appearance.giftMethod !== 'messengers') return dto
  const bots = enabledBots('messengers').filter((channel) => giftBot(channel))
  dto.appearance.availableBots = bots
  // Without a connected bot the guest has no way to claim: the page has no phone path in this mode.
  if (!bots.length && dto.publicState === 'wheel') dto.publicState = 'paused'
  return dto
}

// The root redirect and the destination must agree even after a bot is disconnected.
export function activeCampaign(sqlite: SqliteClient, now = Date.now()) {
  const settings = getClinicSettingsRow(sqlite)
  const candidates = sqlite.prepare(`SELECT * FROM campaigns WHERE status='ACTIVE' AND is_archived=0
    AND (starts_at_ms IS NULL OR starts_at_ms<=?) AND (ends_at_ms IS NULL OR ends_at_ms>=?)
    ORDER BY published_at_ms DESC, updated_at_ms DESC`)
  for (const row of candidates.iterate(now, now) as Iterable<DbCampaignRow>) {
    const dto = guestCampaign(row, readSectors(sqlite, row.id), settings, now)
    if (dto.publicState === 'wheel') return { slug: row.slug }
  }
  return null
}
