import {
  formatMskDateYmd,
  mskDateEndInclusiveMs,
  mskDateStartMs,
  DAY_MS,
} from '../../../../shared/domain/msk'
import { analyticsFilter } from '../../../../shared/schemas/admin'
import { readAnalyticsOverview } from '../../../utils/analytics-overview'
import { throwApiError } from '../../../utils/errors'
import { getSqlite } from '../../../db/client'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const parsed = analyticsFilter.safeParse(getQuery(event))
  if (!parsed.success)
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_QUERY',
      message: 'Проверьте период и фильтры аналитики.',
    })
  const { from: customFrom, to: customTo, period } = parsed.data
  const campaignId = parsed.data.campaignId === 'ALL' ? null : (parsed.data.campaignId ?? null)
  const nowMs = Date.now()
  let fromMs: number | null = null
  let toMs: number | null = null

  if (customFrom || customTo) {
    fromMs = customFrom ? mskDateStartMs(customFrom) : null
    toMs = customTo ? mskDateEndInclusiveMs(customTo) : null
  } else if (period === 'today') {
    fromMs = mskDateStartMs(formatMskDateYmd(nowMs))
  } else if (period === '7d') {
    fromMs = mskDateStartMs(formatMskDateYmd(nowMs - 6 * DAY_MS))
  } else if (period === '30d') {
    fromMs = mskDateStartMs(formatMskDateYmd(nowMs - 29 * DAY_MS))
  }

  return readAnalyticsOverview(getSqlite(), { campaignId, fromMs, toMs, nowMs })
})
