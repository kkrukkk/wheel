import { createAltchaChallenge } from '../../../utils/altcha'
import { getAppEnv } from '../../../utils/env'
import { throwApiError } from '../../../utils/errors'

export default defineEventHandler(async (event) => {
  const env = getAppEnv()
  if (!env.ALTCHA_ENABLED) {
    throwApiError(event, {
      statusCode: 404,
      code: 'ALTCHA_DISABLED',
      message: 'Проверка PoW отключена.',
    })
  }
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return await createAltchaChallenge()
})
