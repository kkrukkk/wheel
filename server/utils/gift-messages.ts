import { errorFields, logger } from './logger'
import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { CHAT_CONSENT } from '../../shared/constants/domain'
import { normalizePhoneToE164 } from '../../shared/domain/phone'
import { getAppEnv } from './env'
import { matchesSecret, type GiftBot } from './gift-bot-config'

const id = z.number().int().positive()
const callbackId = z.string().min(1).max(256)
const callbackPayload = z.string().regex(/^gift:(accept|decline):[A-Za-z0-9_-]{43}$/)
const telegramCallback = z.object({
  callback_query: z.object({
    id: callbackId,
    from: z.object({ id, is_bot: z.literal(false) }),
    message: z.object({ chat: z.object({ id, type: z.literal('private') }) }),
    data: callbackPayload,
  }),
})
const telegramUpdate = z.object({
  message: z.object({
    date: z.number().int().optional(),
    from: z.object({ id, is_bot: z.literal(false) }),
    chat: z.object({ id, type: z.literal('private') }),
    text: z.string().optional(),
    contact: z.object({ phone_number: z.string().max(32), user_id: id.optional() }).optional(),
  }),
})
const maxUser = z.object({ user_id: id, is_bot: z.literal(false).optional() })
const maxUpdate = z.discriminatedUnion('update_type', [
  z.object({
    update_type: z.literal('message_callback'),
    callback: z.object({ callback_id: callbackId, payload: callbackPayload, user: maxUser }),
    message: z.object({ recipient: z.object({ chat_type: z.literal('dialog') }) }),
  }),
  z.object({
    update_type: z.literal('bot_started'),
    timestamp: z.number().int().optional(),
    user: maxUser,
    payload: z.string().max(128).nullish(),
  }),
  z.object({
    update_type: z.literal('message_created'),
    timestamp: z.number().int().optional(),
    message: z.object({
      sender: maxUser,
      recipient: z.object({ chat_type: z.literal('dialog') }),
      body: z.object({
        attachments: z
          .array(z.object({ type: z.string(), payload: z.unknown() }))
          .max(20)
          .nullish(),
      }),
    }),
  }),
])
const signedContact = z.object({
  vcf_info: z.string().max(4096),
  hash: z.string().max(128),
  max_info: z.object({ user_id: id.optional() }).nullish(),
})

function maxPhone(bot: GiftBot, userId: number, payload: unknown) {
  const parsed = signedContact.safeParse(payload)
  if (!parsed.success) return null
  const { vcf_info, hash, max_info } = parsed.data
  if (max_info?.user_id && max_info.user_id !== userId) return null
  const card = vcf_info.replaceAll('\\r\\n', '\r\n')
  const signature = createHmac('sha256', bot.token).update(card).digest()
  if (
    !matchesSecret(signature.toString('hex'), hash) &&
    !matchesSecret(signature.toString('base64'), hash)
  )
    return null
  const numbers = [...card.matchAll(/^TEL(?:;[^:\r\n]*)?:(\+?\d{10,15})\r?$/gim)]
  return numbers.length === 1 ? normalizePhoneToE164(numbers[0]?.[1]) : null
}

export type GiftEvent =
  | { recipient: string; start: string; sentMs?: number }
  | { recipient: string; decision: 'accept' | 'decline'; startHash: string; callbackId: string }
  | { recipient: string; cancel: true; sentMs?: number }
  | { recipient: string; phone: string | null; sentMs?: number }

function decision(recipient: number, id: string, payload: string): GiftEvent {
  // Encode the link digest, never the start credential. The sender must also own the prompt.
  const [, action, digest] = payload.split(':')
  return {
    recipient: String(recipient),
    decision: action === 'accept' ? 'accept' : 'decline',
    startHash: Buffer.from(digest!, 'base64url').toString('hex'),
    callbackId: id,
  }
}

export function parseGiftEvent(bot: GiftBot, body: unknown): GiftEvent | null {
  if (bot.channel === 'telegram') {
    const callback = telegramCallback.safeParse(body)
    if (callback.success) {
      const { from, message, id, data } = callback.data.callback_query
      return from.id === message.chat.id ? decision(from.id, id, data) : null
    }
    const parsed = telegramUpdate.safeParse(body)
    if (!parsed.success) return null
    const { chat, from, text, contact } = parsed.data.message
    if (chat.id !== from.id) return null
    const recipient = String(from.id)
    const sentMs = parsed.data.message.date ? parsed.data.message.date * 1000 : undefined
    if (text === CHAT_CONSENT.decline || text === '/cancel')
      return { recipient, cancel: true, sentMs }
    // Any /start from the menu or a mangled link gets the same guidance as a bare one.
    const start = text?.match(/^\/start(?:@\w+)?(?:\s+(\S+))?$/)
    if (start)
      return {
        recipient,
        sentMs,
        start: start[1] && /^[a-zA-Z0-9_-]{32}$/.test(start[1]) ? start[1] : '',
      }
    if (contact)
      return {
        recipient,
        sentMs,
        phone: contact.user_id === from.id ? normalizePhoneToE164(contact.phone_number) : null,
      }
    return null
  }
  const parsed = maxUpdate.safeParse(body)
  if (!parsed.success) return null
  const update = parsed.data
  if (update.update_type === 'message_callback') {
    const { callback_id, user, payload } = update.callback
    return decision(user.user_id, callback_id, payload)
  }
  if (update.update_type === 'bot_started')
    return {
      recipient: String(update.user.user_id),
      sentMs: update.timestamp,
      start: update.payload && /^[a-zA-Z0-9_-]{32}$/.test(update.payload) ? update.payload : '',
    }
  const sender = update.message.sender.user_id
  const contact = update.message.body.attachments?.find((a) => a.type === 'contact')
  return contact
    ? {
        recipient: String(sender),
        sentMs: update.timestamp,
        phone: maxPhone(bot, sender, contact.payload),
      }
    : null
}

export interface GiftMessage {
  text: string
  askPhone?: boolean
  consentUrl?: string
  startHash?: string
  code?: string
  bookingUrl?: string
  bookingLabel?: string
}
function messageButtons(message: GiftMessage, telegram: boolean) {
  const { askPhone, startHash, consentUrl, bookingUrl, bookingLabel = 'Записаться', code } = message
  const urlButton = (text: string, url: string) =>
    telegram ? { text, url } : { type: 'link', text, url }
  const decisionButton = (action: 'accept' | 'decline') => {
    const payload = 'gift:' + action + ':' + Buffer.from(startHash!, 'hex').toString('base64url')
    const text = CHAT_CONSENT[action]
    return telegram ? { text, callback_data: payload } : { type: 'callback', text, payload }
  }
  if (askPhone) {
    const text = 'Поделиться номером'
    return telegram
      ? [[{ text, request_contact: true }], [{ text: CHAT_CONSENT.decline }]]
      : [[{ type: 'request_contact', text }], ...(startHash ? [[decisionButton('decline')]] : [])]
  }
  if (consentUrl && startHash)
    return [
      [urlButton('Согласие на обработку данных', consentUrl)],
      [decisionButton('accept')],
      [decisionButton('decline')],
    ]
  const text = 'Скопировать промокод'
  return [
    ...(code
      ? [
          [
            telegram
              ? { text, copy_text: { text: code } }
              : { type: 'clipboard', text, payload: code },
          ],
        ]
      : []),
    ...(bookingUrl ? [[urlButton(bookingLabel, bookingUrl)]] : []),
  ]
}

async function postToBot(bot: GiftBot, method: string, body: object) {
  const telegram = bot.channel === 'telegram'
  const url = telegram
    ? getAppEnv().TELEGRAM_API_BASE_URL.replace(/\/$/, '') + '/bot' + bot.token + '/' + method
    : 'https://platform-api2.max.ru/' + method
  try {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
      headers: {
        'Content-Type': 'application/json',
        ...(!telegram ? { Authorization: bot.token } : {}),
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) {
      logger.warn(
        { channel: bot.channel, status: response.status },
        'Gift provider rejected request'
      )
      return false
    }
    const result = (await response.json()) as { ok?: boolean; message?: unknown; success?: boolean }
    return telegram ? result.ok === true : !!result.message || result.success === true
  } catch (err) {
    logger.warn({ channel: bot.channel, ...errorFields(err) }, 'Gift provider unavailable')
    // Native network errors can contain the full Telegram URL, including its token.
    return false
  }
}

export function answerGiftCallback(bot: GiftBot, id: string) {
  return bot.channel === 'telegram'
    ? postToBot(bot, 'answerCallbackQuery', { callback_query_id: id })
    : postToBot(bot, 'answers?callback_id=' + encodeURIComponent(id), {
        notification: 'Ответ получен',
      })
}

export function sendGiftMessage(bot: GiftBot, recipient: string, message: GiftMessage) {
  const { text, askPhone, code } = message
  const telegram = bot.channel === 'telegram'
  const buttons = messageButtons(message, telegram)
  if (telegram) {
    const offset = code ? text.lastIndexOf(code) : -1
    return postToBot(bot, 'sendMessage', {
      chat_id: recipient,
      text,
      entities: code && offset >= 0 ? [{ type: 'code', offset, length: code.length }] : undefined,
      reply_markup: askPhone
        ? { keyboard: buttons, resize_keyboard: true, one_time_keyboard: true }
        : buttons.length
          ? { inline_keyboard: buttons }
          : { remove_keyboard: true },
      link_preview_options: { is_disabled: true },
    })
  }
  return postToBot(bot, 'messages?user_id=' + recipient, {
    text,
    attachments: buttons.length ? [{ type: 'inline_keyboard', payload: { buttons } }] : undefined,
  })
}
