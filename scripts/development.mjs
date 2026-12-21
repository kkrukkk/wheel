import { resolve } from 'node:path'
import './application-imports.mjs'

const { createStaffSchema } = await import('../shared/schemas/admin.ts')

// Validate both accounts before opening SQLite or making HTTP requests.
export function developmentSettings() {
  const dbPath = process.env.DATABASE_PATH || './data/wheel.db'
  if (
    !['development', 'test'].includes(process.env.NODE_ENV) ||
    resolve(dbPath).startsWith('/var/lib/')
  ) {
    throw new Error('Use NODE_ENV=development and a local development database.')
  }
  function account(prefix, email, name, role) {
    const parsed = createStaffSchema.safeParse({
      email: (process.env[prefix + '_EMAIL'] || email).trim().toLowerCase(),
      password: process.env[prefix + '_PASSWORD'],
      name,
      role,
    })
    if (!parsed.success)
      throw new Error('Check ' + prefix + '_EMAIL and ' + prefix + '_PASSWORD (12–128 characters).')
    return parsed.data
  }
  const admin = account('SEED_ADMIN', 'admin@example.test', 'Демо Администратор', 'admin_marketer')
  const reception = account('SEED_RECEPTION', 'reception@example.test', 'Демо Ресепшн', 'reception')
  if (admin.email === reception.email || admin.password === reception.password) {
    throw new Error('Use different emails and passwords for the two development accounts.')
  }
  return { dbPath, admin, reception }
}
