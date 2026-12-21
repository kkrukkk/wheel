import { getRequestId, isSqliteBusy, SERVICE_BUSY, type ApiErrorOptions } from './utils/errors'
import { errorFields, logger } from './utils/logger'

/** Errors raised by Nitro itself (routing, body parsing) carry no API code of their own. */
function fallbackIssue(status: number): Pick<ApiErrorOptions, 'code' | 'message'> {
  if (status === 404) return { code: 'NOT_FOUND', message: 'Ресурс не найден.' }
  if (status === 405)
    return { code: 'METHOD_NOT_ALLOWED', message: 'Метод запроса не поддерживается.' }
  if (status === 413) return { code: 'PAYLOAD_TOO_LARGE', message: 'Запрос слишком большой.' }
  if (status >= 400 && status < 500)
    return { code: 'BAD_REQUEST', message: 'Запрос не удалось обработать. Обновите страницу.' }
  return { code: 'REQUEST_FAILED', message: 'Не удалось выполнить запрос. Повторите позже.' }
}

export default defineNitroErrorHandler((err, event) => {
  if (!event.path.startsWith('/api/') && !event.path.startsWith('/hooks/gifts/')) return
  const requestId = getRequestId(event)
  const known: ApiErrorOptions | undefined =
    event.context.apiError ?? (isSqliteBusy(err) ? SERVICE_BUSY : undefined)
  const status = known?.statusCode ?? (err.statusCode || 500)
  const issue = known ?? fallbackIssue(status)
  if (status >= 500) {
    logger.error(
      { requestId, status, errorCode: issue.code, ...errorFields(err.cause ?? err) },
      'API request failed'
    )
  }
  setResponseStatus(event, status)
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  return send(
    event,
    JSON.stringify({
      error: {
        code: issue.code,
        message: issue.message,
        details: known?.details,
        requestId,
      },
    }),
    'application/json; charset=utf-8'
  )
})
