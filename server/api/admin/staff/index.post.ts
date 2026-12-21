import { randomUUID } from 'node:crypto'
import { hashPassword } from 'better-auth/crypto'
import { createStaffSchema } from '../../../../shared/schemas/admin'
import { getSqlite } from '../../../db/client'
import { writeAuditLog } from '../../../utils/audit'
import { parseBodyOrThrow, throwApiError } from '../../../utils/errors'
import { ensureSessionCurrent, requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user, session } = await requireStaff(event, { roles: ['admin_marketer'] })
  const body = await parseBodyOrThrow(event, createStaffSchema)

  const sqlite = getSqlite()
  const cleanEmail = body.email.trim().toLowerCase()
  const userId = randomUUID()
  const passwordHash = await hashPassword(body.password)
  const nowMs = Date.now()

  const tx = sqlite.transaction(() => {
    ensureSessionCurrent(event, sqlite, session.id)
    if (sqlite.prepare('SELECT 1 FROM user WHERE LOWER(email) = ?').get(cleanEmail)) {
      throwApiError(event, {
        statusCode: 409,
        code: 'EMAIL_ALREADY_EXISTS',
        message: 'Сотрудник с таким рабочим email уже существует.',
      })
    }

    sqlite
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, role, is_active, created_at, updated_at)
         VALUES (?, ?, ?, 1, ?, 1, ?, ?)`
      )
      .run(userId, body.name.trim(), cleanEmail, body.role, nowMs, nowMs)

    sqlite
      .prepare(
        `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
         VALUES (?, ?, 'credential', ?, ?, ?, ?)`
      )
      .run(randomUUID(), userId, userId, passwordHash, nowMs, nowMs)

    writeAuditLog(sqlite, {
      category: 'AUTH',
      action: 'STAFF_CREATE',
      actorUserId: user.id,
      actorRole: user.role,
      entityType: 'user',
      entityId: userId,
      diff: { role: body.role },
      createdAtMs: nowMs,
    })
  })

  tx.immediate()
  setResponseStatus(event, 201)

  return {
    staff: {
      id: userId,
      name: body.name.trim(),
      email: cleanEmail,
      role: body.role,
      isActive: true,
      lastLoginMsk: 'Входов не было',
    },
  }
})
