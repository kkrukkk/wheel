import { z } from 'zod'
import { botChannels } from '../../../../shared/domain/gift-delivery'
import { getSqlite } from '../../../db/client'
import { giftBot, matchesSecret } from '../../../utils/gift-bot-config'
import { claimFromBot } from '../../../utils/gift-claims'
import { answerGiftCallback, parseGiftEvent, sendGiftMessage } from '../../../utils/gift-messages'
import { throwApiError } from '../../../utils/errors'

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const channel = z.enum(botChannels).safeParse(getRouterParam(event, 'channel'))
  const bot = channel.success && giftBot(channel.data)
  if (
    event.context.hostSurface === 'admin' ||
    !bot ||
    !matchesSecret(bot.secret, getRequestHeader(event, bot.header))
  )
    throwApiError(event, {
      statusCode: 403,
      code: 'FORBIDDEN',
      message: 'Источник события не подтверждён.',
    })
  const update = parseGiftEvent(bot, await readBody(event))
  if (update) {
    const reply = claimFromBot(getSqlite(), bot, update)
    // Acknowledging the button is best effort. An expired callback must not retry the issue.
    if ('callbackId' in update) await answerGiftCallback(bot, update.callbackId)
    if (reply && !(await sendGiftMessage(bot, update.recipient, reply)))
      throwApiError(event, {
        statusCode: 503,
        code: 'SERVICE_BUSY',
        message: 'Не удалось ответить в чат.',
      })
  }
  return { ok: true }
})
