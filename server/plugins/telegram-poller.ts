import { getSqlite } from '../db/client'
import { getAppEnv } from '../utils/env'
import { startOutboxPoller } from '../utils/outbox-poller'
import { processPendingTelegramDeliveries } from '../utils/telegram-outbox'

export default defineNitroPlugin((nitro) => {
  if (getAppEnv().NODE_ENV === 'test') return
  nitro.hooks.hook(
    'close',
    startOutboxPoller(
      4000,
      (signal) => processPendingTelegramDeliveries(getSqlite(), { signal }),
      'Telegram outbox poll cycle error'
    )
  )
})
