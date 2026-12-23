import { parseBodyOrThrow } from '../../../utils/errors'
import { getSqlite } from '../../../db/client'
import { getAppEnv } from '../../../utils/env'
import { queryLeads } from '../../../utils/leads-query'
import { leadFilters } from '../../../../shared/schemas/admin'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const q = await parseBodyOrThrow(event, leadFilters)
  const result = queryLeads(getSqlite(), q)
  // Without a notification bot and past failures, Telegram columns and filters are only noise.
  const telegramInUse = Boolean(getAppEnv().TELEGRAM_BOT_TOKEN) || result.failedTelegramCount > 0
  return { ...result, telegramInUse }
})
