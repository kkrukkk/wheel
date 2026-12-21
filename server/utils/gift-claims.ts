import { z } from 'zod'
import { createHmac } from 'node:crypto'
import { chatConsentText } from '../../shared/constants/domain'
import { cleanAttribution } from '../../shared/domain/attribution'
import { enabledBots } from '../../shared/domain/gift-delivery'
import { giftLinkSchema, type GiftLinkRequest } from '../../shared/schemas/public'
import type { SqliteClient } from '../db/client'
import {
  issuanceWindow,
  parseCampaignConfigs,
  safeJsonParse,
  type DbCampaignRow,
} from './campaign-mapper'
import { generateOpaqueToken, sha256Hex } from './crypto'
import { getAppEnv } from './env'
import type { GiftBot } from './gift-bot-config'
import type { GiftEvent, GiftMessage } from './gift-messages'
import { journeyHash } from './journeys'
import { heldRecoveryCredential } from './recovery'
import { executeAtomicSpin } from './spin-engine'
import { readHold, selectedLanding } from './spin-holds'

export function createGiftLink(
  db: SqliteClient,
  slug: string,
  token: string,
  body: GiftLinkRequest,
  bot: GiftBot
) {
  return db
    .transaction(() => {
      const now = Date.now()
      const campaign = db.prepare('SELECT * FROM campaigns WHERE slug=?').get(slug) as
        DbCampaignRow | undefined
      if (
        !campaign ||
        campaign.status !== 'ACTIVE' ||
        campaign.offer_revision !== body.revision ||
        issuanceWindow(campaign, now) !== 'open'
      )
        return null
      const { valid, appearance } = parseCampaignConfigs(campaign)
      if (
        !valid ||
        body.channel !== bot.channel ||
        !enabledBots(appearance.giftMethod).includes(bot.channel)
      )
        return null
      const hold = readHold(db, campaign, token, now)
      if (!hold || hold.contact_tag) return null
      const selected = selectedLanding(hold, body.selection)
      if (!selected) return null
      // The link commits the choice. Release the other prize before the guest leaves the page.
      if (hold.first_sector_id !== null)
        db.prepare(
          `UPDATE spin_holds SET sector_id=?, landing=?, first_sector_id=NULL, first_landing=NULL
           WHERE token_hash=?`
        ).run(selected.winningSectorId, selected.landingOffsetRatio, hold.token_hash)
      const ref = generateOpaqueToken()
      const context = {
        ...body,
        pdnConsent: undefined,
        altchaPayload: undefined,
        attribution: {
          ...cleanAttribution(body.attribution),
          deviceType: body.attribution?.deviceType,
        },
      }
      // Switching channels revokes any previous link and pending contact prompt for this hold.
      db.prepare(
        `INSERT OR REPLACE INTO gift_links(hold_hash,start_hash,channel,context_json,recovery_hash,created_ms)
      VALUES(?,?,?,?,?,?)`
      ).run(
        hold.token_hash,
        sha256Hex(ref),
        bot.channel,
        JSON.stringify(context),
        sha256Hex(heldRecoveryCredential(slug, token)),
        now
      )
      // Links expire with the hold; the journey keeps that a chat was opened, for analytics.
      if (body.journey && !body.untracked)
        db.prepare(
          `UPDATE journeys SET bot_link_ms=?,bot_channel=?
            WHERE id=? AND campaign_id=? AND issued_ms IS NULL`
        ).run(now, bot.channel, journeyHash(campaign, body.journey), campaign.id)
      return bot.link + '?start=' + ref
    })
    .immediate()
}

// Only authenticated bot events can set these fields. The public link schema is strict.
const savedLinkSchema = giftLinkSchema.extend({
  chatStartedMs: z.int().optional(),
  chatConsentMs: z.int().positive().optional(),
})
interface PendingLink {
  hold_hash: string
  start_hash: string
  account_hash: string | null
  recovery_hash: string
  context_json: string
  created_ms: number
  slug: string
}
const expired = {
  text: 'Ссылка больше не действует. Откройте акцию в прежней вкладке. Если бронь ещё действует, получите новую ссылку.',
}
const alreadySent = {
  text: 'Подарок уже отправлен в этот чат. Промокод — в сообщении выше.',
}
const claimedElsewhere = {
  text: 'Подарок по этой ссылке уже получен в другом аккаунте.',
}
const askPhone = {
  text: 'Для получения подарка поделитесь своим номером с помощью кнопки ниже.',
  askPhone: true,
}
const unlinked = {
  text: 'Чтобы получить подарок, откройте этот чат кнопкой на странице акции после розыгрыша.',
}
export function claimFromBot(db: SqliteClient, bot: GiftBot, event: GiftEvent): GiftMessage | null {
  const env = getAppEnv()
  const account = createHmac('sha256', env.BETTER_AUTH_SECRET)
    .update('gift:' + bot.channel + ':' + event.recipient)
    .digest('hex')
  return db
    .transaction(() => {
      const now = Date.now()
      const starting = 'start' in event
      const callback = 'decision' in event
      const startHash =
        starting && event.start ? sha256Hex(event.start) : callback ? event.startHash : null
      const link = db
        .prepare(
          `SELECT g.*,c.slug FROM gift_links g JOIN spin_holds h ON g.hold_hash=h.token_hash
          JOIN campaigns c ON c.id=h.campaign_id WHERE g.channel=? AND h.expires_ms>? AND h.revision=c.offer_revision
          AND ${startHash ? 'g.start_hash' : 'g.account_hash'}=?`
        )
        .get(bot.channel, now, startHash ?? account) as PendingLink | undefined
      if (starting && !event.start && !link) return unlinked
      if (!link && startHash) {
        // A retried start after a successful issue must not send an expiry notice.
        const issued = db
          .prepare(
            `SELECT d.account_hash,d.sent_ms,e.status,e.expires_at_ms FROM entitlements e JOIN gift_deliveries d ON d.lead_id=e.lead_id
          WHERE e.idempotency_key_hash=?`
          )
          .get(sha256Hex('bot:' + startHash)) as
          | { account_hash: string; sent_ms: number | null; status: string; expires_at_ms: number }
          | undefined
        if (issued) {
          if (issued.account_hash !== account) return claimedElsewhere
          if (issued.status !== 'ISSUED' || issued.expires_at_ms < now) return expired
          return issued.sent_ms !== null
            ? alreadySent
            : {
                text: 'Подарок закреплён. Отправляем код в этот чат. Чтобы увидеть его сразу, вернитесь на страницу акции в том же браузере.',
              }
        }
      }
      if (!link || (link.account_hash && link.account_hash !== account)) {
        if (starting || callback) return expired
        // A contact shared after the reservation ended still gets an answer,
        // except for a provider retry of the contact that has just issued the gift.
        const issued = db
          .prepare(
            `SELECT 1 FROM gift_deliveries d JOIN leads l ON l.id=d.lead_id
          WHERE d.account_hash=? AND l.created_at_ms>?`
          )
          .get(account, now - 3600000)
        return issued ? null : expired
      }
      const parsedBody = savedLinkSchema.safeParse(safeJsonParse(link.context_json, null))
      if (!parsedBody.success) return expired
      const body = parsedBody.data
      // Compare provider timestamps on the same clock. Older links only have the
      // server time, so allow for Telegram's one-second precision in that case.
      if (
        !starting &&
        !callback &&
        event.sentMs !== undefined &&
        event.sentMs < (body.chatStartedMs ?? link.created_ms - 999)
      )
        return null
      const campaign = db
        .prepare('SELECT * FROM campaigns WHERE slug=?')
        .get(link.slug) as DbCampaignRow
      const { valid, appearance, legal } = parseCampaignConfigs(campaign)
      if (
        !valid ||
        issuanceWindow(campaign, now) !== 'open' ||
        campaign.status !== 'ACTIVE' ||
        !enabledBots(appearance.giftMethod).includes(bot.channel)
      )
        return expired
      if (callback && link.account_hash !== account) return expired
      if ('cancel' in event || (callback && event.decision === 'decline')) {
        db.prepare('DELETE FROM gift_links WHERE hold_hash=?').run(link.hold_hash)
        return {
          text: 'Сертификат не выдан. Чтобы продолжить до окончания брони, запросите новую ссылку на странице акции.',
        }
      }
      if (starting) {
        // Only the most recent private request from this account can consume the next contact.
        db.prepare('DELETE FROM gift_links WHERE account_hash=? AND hold_hash<>?').run(
          account,
          link.hold_hash
        )
        db.prepare('UPDATE gift_links SET account_hash=?, context_json=? WHERE hold_hash=?').run(
          account,
          JSON.stringify({ ...body, chatStartedMs: body.chatStartedMs ?? event.sentMs }),
          link.hold_hash
        )
      }
      // A link, /start and a shared contact are never consent. The callback is bound
      // to this link and private account. Repeated taps keep the first consent time.
      const consentMs = body.chatConsentMs ?? (callback ? now : undefined)
      if (!consentMs) {
        return {
          text: chatConsentText(appearance.botPhoneRequired),
          consentUrl: legal.pdnConsentUrl,
          startHash: link.start_hash,
        }
      }
      let phone: string | null = null
      if (appearance.botPhoneRequired) {
        if (callback && !body.chatConsentMs) {
          db.prepare('UPDATE gift_links SET context_json=? WHERE hold_hash=?').run(
            JSON.stringify({ ...body, chatConsentMs: consentMs }),
            link.hold_hash
          )
        }
        if (starting || callback || !event.phone)
          return {
            ...askPhone,
            startHash: link.start_hash,
            text:
              starting || callback
                ? askPhone.text
                : 'Не удалось подтвердить номер. Нажмите «Поделиться номером» в этом чате.',
          }
        phone = event.phone
      } else if (!callback) return null
      const result = executeAtomicSpin(
        db,
        {
          campaignSlug: link.slug,
          revision: body.revision,
          selection: body.selection,
          attribution: body.attribution,
          journey: body.journey,
          untracked: body.untracked,
          idempotencyKey: 'bot:' + link.start_hash,
          canonicalPhone: phone,
          pdnConsent: true,
          clientIp: '',
          userAgent: bot.channel,
          bot: {
            channel: bot.channel,
            recipient: event.recipient,
            accountHash: account,
            holdHash: link.hold_hash,
            recoveryHash: link.recovery_hash,
            consentMs,
          },
        },
        { appOrigin: env.ADMIN_APP_ORIGIN }
      )
      if (!result.ok) {
        if (result.code === 'ALREADY_PARTICIPATED')
          db.prepare('DELETE FROM spin_holds WHERE token_hash=?').run(link.hold_hash)
        return { text: result.message }
      }
      // The outbox was committed with the single entitlement. Do not send inside the transaction.
      return null
    })
    .immediate()
}
