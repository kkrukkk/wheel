import { randomUUID } from 'node:crypto'
import Database from 'better-sqlite3'
import { expect, test } from '@playwright/test'
import { ADMIN, RECEPTION, signIn } from './sign-in'

// A local, single-worker fixture lets us advance stored deadlines without sleeping
// for hours or adding clock controls to production endpoints.
test.skip(!!process.env.E2E_BASE_URL, 'Requires the isolated local database')

function fixture() {
  const path = process.env.WHEEL_E2E_DATABASE
  if (!path) throw Error('Local database fixture is missing')
  return new Database(path, { fileMustExist: true })
}

test('A14: clinic IP policy applies equally to sign-in and an existing session', async ({
  request,
  baseURL,
}) => {
  const db = fixture()
  const allowed = { 'X-Real-IP': '192.0.2.21', origin: baseURL! }
  const blocked = { ...allowed, 'X-Real-IP': '192.0.2.22' }
  const previous = db.prepare('SELECT clinic_ip_allowlist FROM clinic_settings').pluck().get()
  const set = db.prepare('UPDATE clinic_settings SET clinic_ip_allowlist=? WHERE id=1')
  try {
    set.run(allowed['X-Real-IP'])
    const denied = await request.post('/api/auth/sign-in/email', { headers: blocked, data: ADMIN })
    expect(denied.status()).toBe(403)
    expect((await denied.json()).error.code).toBe('IP_NOT_ALLOWED')
    expect(denied.headers()['set-cookie']).toBeUndefined()
    const failed = await request.post('/api/auth/sign-in/email', {
      headers: allowed,
      data: { email: 'unknown@example.test', password: randomUUID() },
    })
    expect(failed.status()).toBe(401)
    expect(await failed.json()).toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: expect.any(String),
        requestId: failed.headers()['x-request-id'],
      },
    })
    const login = await request.post('/api/auth/sign-in/email', { headers: allowed, data: ADMIN })
    expect(await login.json()).toEqual({ ok: true })
    expect(login.headers()['set-cookie']).toMatch(/HttpOnly/i)
    const audit = db.prepare("SELECT * FROM audit_logs WHERE category='AUTH'").all()
    expect(audit.length).toBeGreaterThan(0)
    const serialized = JSON.stringify(audit)
    expect(serialized).not.toContain(allowed['X-Real-IP'])
    expect(serialized).not.toContain(blocked['X-Real-IP'])
    expect((await request.get('/api/admin/me', { headers: allowed })).status()).toBe(200)
    expect((await request.get('/api/admin/me', { headers: blocked })).status()).toBe(403)
  } finally {
    set.run(previous)
    db.close()
  }
})

for (const { account, idleHours } of [
  { account: ADMIN, idleHours: 1 },
  { account: RECEPTION, idleHours: 4 },
]) {
  test(
    'A14: ' + idleHours + 'h idle and 12h absolute limits revoke the session',
    async ({ request, baseURL }) => {
      const db = fixture()
      try {
        for (const idle of [true, false]) {
          expect((await signIn(request, baseURL!, account)).ok()).toBe(true)
          const session = db
            .prepare(
              'SELECT s.id FROM session s JOIN user u ON u.id=s.user_id WHERE u.email=? ORDER BY s.created_at DESC LIMIT 1'
            )
            .pluck()
            .get(account.email)
          const hour = 3_600_000
          const now = Date.now()
          db.prepare('UPDATE session SET created_at=?,last_activity_at=? WHERE id=?').run(
            now - (idle ? idleHours + 1 : 13) * hour,
            now - (idle ? idleHours * hour + 1000 : 0),
            session
          )
          const response = await request.get('/api/admin/me')
          expect(response.status()).toBe(401)
          expect((await response.json()).error.code).toBe(
            idle ? 'SESSION_IDLE_EXPIRED' : 'SESSION_ABSOLUTE_EXPIRED'
          )
          expect(db.prepare('SELECT 1 FROM session WHERE id=?').get(session)).toBeUndefined()
        }
      } finally {
        db.close()
      }
    }
  )
}

test('A3: expired or revoked recovery clears the credential and SSR hint', async ({
  request,
  baseURL,
}) => {
  const db = fixture()
  const headers = { origin: baseURL! }
  const path = '/api/public/campaigns/bellarti-winter'
  const { revision } = await (await request.get(path)).json()
  try {
    expect((await signIn(request, baseURL!)).ok()).toBe(true)
    for (const status of [404, 410]) {
      const spin = await request.post(path + '/spin', {
        headers,
        data: {
          revision,
          phone: '+79000001' + status,
          pdnConsent: true,
          idempotencyKey: randomUUID(),
        },
      })
      expect(spin.ok()).toBe(true)
      const { entitlement } = await spin.json()
      const cookies = async () =>
        (await request.storageState()).cookies.filter((c) => c.name.startsWith('reme_rec_'))
      expect(await cookies()).toHaveLength(2)
      if (status === 410) {
        const voided = await request.post('/api/admin/entitlements/' + entitlement.id + '/void', {
          headers,
          data: { reason: 'По просьбе гостя' },
        })
        expect(voided.ok()).toBe(true)
      } else
        db.prepare('UPDATE entitlements SET recovery_expires_at_ms=1 WHERE id=?').run(
          entitlement.id
        )
      const recovery = await request.post(path + '/recovery', { headers })
      expect(recovery.status()).toBe(status)
      expect((await recovery.json()).error.code).toBe(
        status === 410 ? 'RECOVERY_REVOKED' : 'RECOVERY_EXPIRED'
      )
      expect(await cookies()).toHaveLength(0)
      expect((await request.post(path + '/recovery', { headers })).status()).toBe(204)
    }
  } finally {
    db.close()
  }
})
