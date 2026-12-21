import { getSqlite } from '../db/client'
import { getAppEnv } from '../utils/env'
import { errorFields, logger } from '../utils/logger'
import { runRetentionBatch } from '../utils/retention'

export default defineNitroPlugin((nitro) => {
  if (getAppEnv().NODE_ENV === 'test') return
  const timer = setInterval(() => {
    try {
      runRetentionBatch(getSqlite())
    } catch (err) {
      logger.error(errorFields(err), 'Retention job failed')
    }
  }, 60000)
  timer.unref()
  nitro.hooks.hook('close', () => clearInterval(timer))
})
