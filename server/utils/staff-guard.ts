import { eq } from 'drizzle-orm'
import type { H3Event } from 'h3'
import { getDb, getSqlite, type SqliteClient } from '../db/client'
import * as schema from '../db/schema'
import { ADMIN_IDLE_MS, getAuth, RECEPTION_IDLE_MS, SESSION_ABSOLUTE_SECONDS } from './auth'
import { getClientIp, isLoopbackIp } from './client-ip'
import { throwApiError } from './errors'
import type { StaffRole } from '../../shared/constants/domain'

interface StaffGuardOptions {
  roles: readonly StaffRole[]
}

interface AuthenticatedStaff {
  id: string
  name: string
  email: string
  role: StaffRole
  isActive: boolean
}

/**
 * Revokes all active sessions for a staff user in SQLite (A14).
 * Because cookieCache is disabled, revocation takes effect immediately.
 */
export function revokeAllUserSessions(sqlite: SqliteClient, userId: string): void {
  sqlite.prepare('DELETE FROM session WHERE user_id = ?').run(userId)
}

/** A password hash can take long enough for another administrator to revoke this session. */
export function ensureSessionCurrent(event: H3Event, sqlite: SqliteClient, sessionId: string) {
  if (
    !sqlite
      .prepare('SELECT 1 FROM session WHERE id = ? AND expires_at > ?')
      .get(sessionId, Date.now())
  ) {
    throwApiError(event, {
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Сессия завершена. Войдите снова.',
    })
  }
}

export function requireClinicIp(event: H3Event, clientIp: string) {
  const sqlite = getSqlite()
  const row = sqlite
    .prepare('SELECT clinic_ip_allowlist FROM clinic_settings WHERE id = 1')
    .get() as { clinic_ip_allowlist?: string } | undefined
  const raw = row?.clinic_ip_allowlist?.trim()
  if (!raw || isLoopbackIp(clientIp)) return
  const allowed = raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (allowed.length && !allowed.includes(clientIp.trim())) {
    throwApiError(event, {
      statusCode: 403,
      code: 'IP_NOT_ALLOWED',
      message: 'Доступ к кабинету с этого IP-адреса ограничен настройками клиники.',
    })
  }
}

/**
 * Default-deny staff guard enforcing:
 * - active account check
 * - optional clinic IP allowlist
 * - explicit 2-role RBAC
 * - idle + absolute session expiration (A14)
 */
export async function requireStaff(event: H3Event, options: StaffGuardOptions) {
  const auth = getAuth()
  const db = getDb()
  const headers = new Headers()
  for (const [k, v] of Object.entries(getRequestHeaders(event))) {
    if (typeof v === 'string') headers.set(k, v)
  }

  const clientIp = getClientIp(event)
  requireClinicIp(event, clientIp)

  const result = await auth.api.getSession({ headers })
  if (!result) {
    throwApiError(event, {
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Требуется вход в кабинет сотрудника.',
    })
  }

  const rawUser = result.user as typeof result.user & {
    role: StaffRole
    isActive: boolean
  }
  const staffSession = result.session as typeof result.session & {
    lastActivityAt?: Date | null
  }

  const staffUser: AuthenticatedStaff = {
    id: rawUser.id,
    name: rawUser.name,
    email: rawUser.email,
    role: rawUser.role,
    isActive: Boolean(rawUser.isActive),
  }

  if (!staffUser.isActive) {
    revokeAllUserSessions(getSqlite(), staffUser.id)
    throwApiError(event, {
      statusCode: 403,
      code: 'ACCOUNT_DISABLED',
      message: 'Учётная запись отключена. Обратитесь к администратору клиники.',
    })
  }

  const nowMs = Date.now()
  const createdAtMs = new Date(staffSession.createdAt).getTime()
  if (Number.isFinite(createdAtMs) && nowMs - createdAtMs > SESSION_ABSOLUTE_SECONDS * 1000) {
    await db.delete(schema.session).where(eq(schema.session.id, staffSession.id))
    throwApiError(event, {
      statusCode: 401,
      code: 'SESSION_ABSOLUTE_EXPIRED',
      message: 'Истёк максимальный срок действия сессии (12 ч). Войдите снова.',
    })
  }

  const idleLimit = staffUser.role === 'admin_marketer' ? ADMIN_IDLE_MS : RECEPTION_IDLE_MS
  const lastActiveMs = staffSession.lastActivityAt
    ? new Date(staffSession.lastActivityAt).getTime()
    : new Date(staffSession.updatedAt).getTime()

  if (nowMs - lastActiveMs > idleLimit) {
    await db.delete(schema.session).where(eq(schema.session.id, staffSession.id))
    throwApiError(event, {
      statusCode: 401,
      code: 'SESSION_IDLE_EXPIRED',
      message: 'Сессия завершена из-за длительного бездействия. Войдите снова.',
    })
  }

  if (!options.roles.includes(staffUser.role)) {
    throwApiError(event, {
      statusCode: 403,
      code: 'FORBIDDEN_ROLE',
      message: 'Недостаточно прав для выполнения этого действия.',
    })
  }

  await db
    .update(schema.session)
    .set({ lastActivityAt: new Date(nowMs) })
    .where(eq(schema.session.id, staffSession.id))

  return { user: staffUser, session: staffSession, clientIp }
}
