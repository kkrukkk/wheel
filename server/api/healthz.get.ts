import { getSqlite } from '../db/client'

export default defineEventHandler(() => {
  try {
    const sqlite = getSqlite()
    const row = sqlite.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined
    if (row?.ok !== 1) {
      throw new Error('Unexpected SQLite healthcheck result')
    }
    return { ok: true }
  } catch {
    throw createError({ statusCode: 503, statusMessage: 'Service unavailable' })
  }
})
