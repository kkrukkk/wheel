import { hashPassword } from 'better-auth/crypto'
import { randomUUID } from 'node:crypto'
import './application-imports.mjs'
const { openMigratedDatabase } = await import('../server/db/client.ts')

const { createStaffSchema } = await import('../shared/schemas/admin.ts')

const parsed = createStaffSchema.safeParse({
  email: process.env.ADMIN_EMAIL?.trim().toLowerCase(),
  name: process.env.ADMIN_NAME || 'Администратор Re’Me Clinic',
  password: process.env.ADMIN_PASSWORD,
  role: 'admin_marketer',
})
if (!parsed.success) {
  console.error(
    'Check ADMIN_EMAIL, ADMIN_NAME (2–120 characters) and ADMIN_PASSWORD (12–128 characters).'
  )
  process.exit(1)
}

const { email, name, password } = parsed.data
// Reject legacy demo credentials as well as the current local seed values.
if (
  /^Reme(Admin|Reception)!\d{4}#$/.test(password) ||
  ['123456789012', process.env.SEED_ADMIN_PASSWORD, process.env.SEED_RECEPTION_PASSWORD].includes(
    password
  )
) {
  console.error('ERROR: Refusing to provision a known development password.')
  process.exit(1)
}

const dbPath = process.env.DATABASE_PATH || './data/wheel.db'
const { sqlite } = openMigratedDatabase(dbPath)
try {
  const nowMs = Date.now()

  const passwordHash = await hashPassword(password)
  const tx = sqlite.transaction(() => {
    const existing = sqlite
      .prepare("SELECT 1 FROM user WHERE LOWER(email) = ? OR role = 'admin_marketer' LIMIT 1")
      .get(email)
    if (existing) return false

    const userId = randomUUID()
    sqlite
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, role, is_active, created_at, updated_at)
         VALUES (?, ?, ?, 1, 'admin_marketer', 1, ?, ?)`
      )
      .run(userId, name, email, nowMs, nowMs)

    sqlite
      .prepare(
        `INSERT INTO account (id, account_id, provider_id, user_id, password, created_at, updated_at)
         VALUES (?, ?, 'credential', ?, ?, ?, ?)`
      )
      .run(randomUUID(), userId, userId, passwordHash, nowMs, nowMs)

    sqlite
      .prepare(
        `INSERT INTO audit_logs (category, action, actor_user_id, actor_role, entity_type, entity_id, reason, created_at_ms)
         VALUES ('AUTH', 'STAFF_CREATE', ?, 'admin_marketer', 'user', ?, 'Создание первого администратора', ?)`
      )
      .run(userId, userId, nowMs)

    return true
  })

  if (tx.immediate()) {
    console.log('Provisioned the initial administrator.')
  } else {
    console.error('ERROR: An administrator or an account with this email already exists.')
    process.exitCode = 1
  }
} finally {
  sqlite.close()
}
