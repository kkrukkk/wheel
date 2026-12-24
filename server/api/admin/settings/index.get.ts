import type { ReviewLinks } from '../../../../shared/domain/after-visit'
import { formatMskDateTimeRu } from '../../../../shared/domain/msk'
import { getSqlite } from '../../../db/client'
import { getClinicSettingsRow, safeJsonParse } from '../../../utils/campaign-mapper'
import { getConfiguredTelegramChatIds } from '../../../utils/telegram-outbox'
import { getAppEnv } from '../../../utils/env'
import { requireStaff } from '../../../utils/staff-guard'
import { giftBot } from '../../../utils/gift-bot-config'
import { botChannels, readGiftMethod } from '../../../../shared/domain/gift-delivery'

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const db = getSqlite()
  const row = getClinicSettingsRow(db)
  const env = getAppEnv()

  // Only public facts: the bot's address and when it last delivered. Tokens never leave the server.
  const liveMethods = db
    .prepare(
      `SELECT coalesce(json_extract(appearance_config_json,'$.giftMethod'),'phone') method
         FROM campaigns WHERE status IN ('DRAFT','ACTIVE','PAUSED') AND is_archived=0`
    )
    .pluck()
    .all()
    .map(readGiftMethod)
  const messengerCampaigns = liveMethods.filter((m) => m === 'messengers').length
  const anyBot = botChannels.some((channel) => giftBot(channel, env))
  const guestBots = botChannels.map((channel) => {
    const bot = giftBot(channel, env)
    const lastSentMs = db
      .prepare('SELECT max(sent_ms) FROM gift_deliveries WHERE channel=?')
      .pluck()
      .get(channel) as number | null
    return {
      channel,
      address: bot ? bot.link.replace('https://', '') : null,
      lastSentAtMsk: lastSentMs ? formatMskDateTimeRu(lastSentMs) : null,
      // A messenger campaign needs one connected bot: a missing one matters only when it is the last.
      liveCampaigns: bot || !anyBot ? messengerCampaigns : 0,
    }
  })

  return {
    guestBots,
    settings: {
      revision: row.updated_at_ms,
      telegramEnabled: Boolean(row.telegram_enabled),
      telegramChatIds: getConfiguredTelegramChatIds(db, row).chatIds,
      telegramBotConfigured: Boolean(env.TELEGRAM_BOT_TOKEN),
      lastTelegramTestAtMsk: row.last_telegram_test_at_ms
        ? formatMskDateTimeRu(row.last_telegram_test_at_ms)
        : null,
      lastTelegramTestStatus: row.last_telegram_test_status || 'NONE',
      yandexMetricaId: row.yandex_metrica_id,
      vkPixelId: row.vk_pixel_id,
      defaultSqnsBookingUrl: row.default_sqns_booking_url,
      clinicIpAllowlist: row.clinic_ip_allowlist,
      dataRetentionDays: row.data_retention_days,
      reviewLinks: safeJsonParse<ReviewLinks>(row.review_links_json, {}),
    },
  }
})
