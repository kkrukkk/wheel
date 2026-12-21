import type { BotChannel } from '../../shared/domain/gift-delivery'
import {
  certificateRestrictions,
  prizeLimits,
  prizeSubtitle,
  prizeServices,
} from '../../shared/domain/public-terms'
import type { SqliteClient } from '../db/client'
import { buildEntitlementViewDTO, type DbEntitlementRow } from './campaign-mapper'
import { errorFields, logger } from './logger'
import { giftBot } from './gift-bot-config'
import { sendGiftMessage } from './gift-messages'

type PendingGift = DbEntitlementRow & { channel: BotChannel; recipient: string; attempts: number }
export async function deliverGifts(db: SqliteClient, send = sendGiftMessage) {
  // Expired holds are ignored by every reader and purged by the retention job.
  const now = Date.now()
  db.prepare(
    `UPDATE gift_deliveries SET recipient=NULL WHERE recipient IS NOT NULL AND
    NOT EXISTS (SELECT 1 FROM entitlements e WHERE e.lead_id=gift_deliveries.lead_id
      AND e.created_at_ms>?
      AND e.status='ISSUED' AND e.expires_at_ms>=?)`
  ).run(now - 86400000, now)
  const pending = db
    .prepare(
      `SELECT e.*,d.channel,d.recipient,d.attempts FROM gift_deliveries d
    JOIN entitlements e ON e.lead_id=d.lead_id JOIN leads l ON l.id=d.lead_id
    WHERE d.recipient IS NOT NULL AND d.next_ms<=? AND l.erased_at_ms IS NULL
    AND e.status='ISSUED' AND e.expires_at_ms>=? ORDER BY d.next_ms LIMIT 5`
    )
    .all(now, now) as PendingGift[]
  const deliveries = await Promise.allSettled(
    pending.map(async (item) => {
      const bot = giftBot(item.channel)
      // A disconnected bot must not hold the head of the queue for the other channel.
      if (!bot) {
        db.prepare('UPDATE gift_deliveries SET next_ms=? WHERE lead_id=?').run(
          now + 300000,
          item.lead_id
        )
        return
      }
      const gift = buildEntitlementViewDTO(item, now)
      const text = [
        gift.resultHeadline + ' · Re’Me Clinic',
        gift.shortLabel,
        prizeSubtitle(gift),
        prizeServices(gift),
        ...prizeLimits(gift),
        certificateRestrictions(gift),
        'Промокод: ' + gift.code,
        'Действует ' + gift.expiresAtMskLabel,
        gift.codeMode === 'STATIC'
          ? 'При визите назовите номер телефона.'
          : 'Покажите промокод администратору при визите.',
      ]
        .filter(Boolean)
        .join('\n')
      let sent = false
      try {
        sent = await send(bot, item.recipient, {
          text,
          code: gift.code,
          bookingUrl: gift.sqnsBookingUrl,
          bookingLabel: gift.bookingLabel,
        })
      } catch (err) {
        logger.warn({ channel: item.channel, ...errorFields(err) }, 'Gift send failed')
      }
      const next = now + Math.min(3600000, 5000 * 2 ** Math.min(item.attempts, 10))
      db.prepare(
        `UPDATE gift_deliveries SET attempts=attempts+1, next_ms=?, sent_ms=?,
      recipient=CASE WHEN ? THEN NULL ELSE recipient END WHERE lead_id=?`
      ).run(next, sent ? Date.now() : null, Number(sent), item.lead_id)
    })
  )
  // Never release the poller's lock while sibling sends are still running.
  for (const result of deliveries) {
    if (result.status === 'rejected')
      logger.warn(errorFields(result.reason), 'Gift delivery failed')
  }
}
