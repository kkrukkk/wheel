import { z } from 'zod'
import type { H3Event } from 'h3'
import { getSqlite } from '../../db/client'
import { writeAuditLog } from '../../utils/audit'
import { requireClinicIp } from '../../utils/staff-guard'
import { getAuth } from '../../utils/auth'
import { getClientIp } from '../../utils/client-ip'
import { parseBodyOrThrow, throwApiError } from '../../utils/errors'
import { checkAuthBackoff, clearAuthBackoff, recordAuthFailure } from '../../utils/rate-limit'

// Only the endpoints the workspace uses reach Better Auth. Anything else it ships (sign-up,
// password reset and change, profile updates, account deletion) stays closed even if a future
// version enables it by default: staff accounts are managed through /api/admin/staff/*.
const ALLOWED_AUTH_PATHS = new Set(['/api/auth/sign-in/email', '/api/auth/sign-out'])

const signInSchema = z.strictObject({
  email: z.string().trim().toLowerCase().email().max(160),
  password: z.string().min(1).max(128),
})

// Only forward the verified peer IP, browser identity, origin and cookie to Better Auth.
function authRequest(event: H3Event, clientIp: string, body: object) {
  const headers = new Headers({ 'content-type': 'application/json' })
  for (const key of ['origin', 'cookie', 'user-agent']) {
    const value = getRequestHeader(event, key)
    if (value) headers.set(key, value)
  }
  if (clientIp) headers.set('x-real-ip', clientIp)
  return new Request(getRequestURL(event), { method: 'POST', headers, body: JSON.stringify(body) })
}

// Keep the session token exclusively in Better Auth's HttpOnly cookie.
function authResult(event: H3Event, response: Response) {
  for (const cookie of response.headers.getSetCookie())
    appendResponseHeader(event, 'Set-Cookie', cookie)
  if (response.ok) return { ok: true }
  const retry = response.headers.get('retry-after') || response.headers.get('x-retry-after')
  if (retry && /^\d+$/.test(retry)) setResponseHeader(event, 'Retry-After', Number(retry))
  if (response.status === 429) {
    throwApiError(event, {
      statusCode: 429,
      code: 'AUTH_RATE_LIMITED',
      message: 'Слишком много запросов. Повторите позже.',
    })
  }
  throwApiError(event, {
    statusCode: response.status,
    code: response.status === 401 ? 'INVALID_CREDENTIALS' : 'AUTH_FAILED',
    message:
      response.status === 401
        ? 'Неверная рабочая почта или пароль.'
        : 'Не удалось выполнить запрос. Повторите позже.',
  })
}

export default defineEventHandler(async (event) => {
  const path = getRequestURL(event).pathname.replace(/\/$/, '')
  const method = event.method.toUpperCase()
  const clientIp = getClientIp(event)

  // Staff password resets & profile lifecycle are managed strictly via /api/admin/staff/*
  // which enforces mandatory password length and immediate full-session revocation (A14).
  if (!ALLOWED_AUTH_PATHS.has(path)) {
    throwApiError(event, {
      statusCode: 403,
      code: 'ENDPOINT_DISABLED',
      message: 'Управление паролем и учётной записью выполняется через администратора клиники.',
    })
  }

  if (method !== 'POST') {
    throwApiError(event, {
      statusCode: 405,
      code: 'METHOD_NOT_ALLOWED',
      message: 'Метод запроса не поддерживается.',
    })
  }

  // Per-(account + IP) progressive backoff for sign-in (A13 — zero global DoS)
  if (path === '/api/auth/sign-in/email') {
    requireClinicIp(event, clientIp)
    const body = await parseBodyOrThrow(event, signInSchema)
    const emailKey = body.email
    const backoff = checkAuthBackoff(emailKey, clientIp)
    if (!backoff.allowed) {
      setResponseHeader(event, 'Retry-After', backoff.retryAfterSec)
      throwApiError(event, {
        statusCode: 429,
        code: 'AUTH_RATE_LIMITED',
        message: `Слишком много неудачных попыток входа. Повторите через ${backoff.retryAfterSec} сек.`,
      })
    }

    const webReq = authRequest(event, clientIp, body)
    const response = await getAuth().handler(webReq)
    const sqlite = getSqlite()

    if (response.status >= 400) {
      recordAuthFailure(emailKey, clientIp)
      writeAuditLog(sqlite, {
        category: 'AUTH',
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        entityId: 'sign-in',
        diff: { status: response.status },
      })
    } else {
      clearAuthBackoff(emailKey, clientIp)
      const signedInUser = sqlite
        .prepare('SELECT id, role FROM user WHERE email = ?')
        .get(emailKey) as { id: string; role: string } | undefined
      writeAuditLog(sqlite, {
        category: 'AUTH',
        action: 'LOGIN_CREDENTIALS_OK',
        actorUserId: signedInUser?.id ?? null,
        actorRole: signedInUser?.role ?? null,
        entityType: signedInUser ? 'user' : 'auth',
        entityId: signedInUser?.id ?? 'sign-in',
      })
    }
    return authResult(event, response)
  }

  const webReq = authRequest(event, clientIp, {})
  const auth = getAuth()
  const current = await auth.api.getSession({ headers: webReq.headers })
  const response = await auth.handler(webReq)
  if (response.ok && current) {
    writeAuditLog(getSqlite(), {
      category: 'AUTH',
      action: 'LOGOUT',
      actorUserId: current.user.id,
      actorRole: current.user.role,
      entityType: 'user',
      entityId: current.user.id,
    })
  }
  return authResult(event, response)
})
