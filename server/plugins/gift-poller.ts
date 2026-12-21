import { getSqlite } from '../db/client'
import { getAppEnv } from '../utils/env'
import { deliverGifts } from '../utils/gift-outbox'
import { startOutboxPoller } from '../utils/outbox-poller'

export default defineNitroPlugin((nitro) => {
  if (getAppEnv().NODE_ENV === 'test') return
  nitro.hooks.hook(
    'close',
    startOutboxPoller(2500, () => deliverGifts(getSqlite()), 'Gift delivery cycle failed')
  )
})
