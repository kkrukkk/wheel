import { timingSafeEqual } from 'node:crypto'
import type { BotChannel } from '../../shared/domain/gift-delivery'
import { getAppEnv } from './env'

export function giftBot(channel: BotChannel, env = getAppEnv()) {
  const telegram = channel === 'telegram'
  const name = telegram ? env.GIFT_TELEGRAM_NAME : env.GIFT_MAX_NAME
  const token = telegram ? env.GIFT_TELEGRAM_TOKEN : env.GIFT_MAX_TOKEN
  const secret = telegram ? env.GIFT_TELEGRAM_SECRET : env.GIFT_MAX_SECRET
  if (
    !/^[A-Za-z0-9_]{3,64}$/.test(name) ||
    !token ||
    !/^[A-Za-z0-9_-]{32,64}$/.test(secret) ||
    env.GIFT_MAX_SECRET === env.GIFT_TELEGRAM_SECRET ||
    env.GIFT_MAX_TOKEN === env.GIFT_TELEGRAM_TOKEN ||
    token === env.TELEGRAM_BOT_TOKEN
  )
    return null
  return {
    channel,
    token,
    secret,
    link: (telegram ? 'https://t.me/' : 'https://max.ru/') + name,
    header: telegram ? 'x-telegram-bot-api-secret-token' : 'x-max-bot-api-secret',
  }
}
export type GiftBot = NonNullable<ReturnType<typeof giftBot>>
export function matchesSecret(expected: string, received: string | undefined) {
  if (!received) return false
  const a = Buffer.from(expected),
    b = Buffer.from(received)
  return a.length === b.length && timingSafeEqual(a, b)
}
