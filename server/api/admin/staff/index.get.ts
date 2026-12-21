import { formatMskDateTimeRu } from '../../../../shared/domain/msk'
import { getSqlite } from '../../../db/client'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })

  const rows = getSqlite()
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.is_active, u.created_at,
              (SELECT MAX(s.updated_at) FROM session s WHERE s.user_id = u.id) AS last_session_ms,
              (SELECT MAX(a.created_at_ms)
                 FROM audit_logs a
                WHERE a.category = 'AUTH'
                  AND a.action = 'LOGIN_CREDENTIALS_OK'
                  AND a.actor_user_id = u.id) AS last_login_audit_ms
       FROM user u
       ORDER BY u.created_at ASC`
    )
    .all() as Array<{
    id: string
    name: string
    email: string
    role: 'admin_marketer' | 'reception'
    is_active: number
    created_at: number
    last_session_ms: number | null
    last_login_audit_ms: number | null
  }>

  return {
    staff: rows.map((r) => {
      const lastLoginMs = Math.max(r.last_session_ms ?? 0, r.last_login_audit_ms ?? 0)
      return {
        id: r.id,
        name: r.name,
        email: r.email,
        role: r.role,
        isActive: Boolean(r.is_active),
        isSelf: r.id === user.id,
        lastLoginMsk: lastLoginMs > 0 ? formatMskDateTimeRu(lastLoginMs) : 'Входов не было',
      }
    }),
  }
})
