import {
  formatMskDateYmd,
  mskDateEndInclusiveMs,
  mskDateStartMs,
  parseRuOrIsoDateToYmd,
} from '../../../../shared/domain/msk'
import { z } from 'zod'
import { readAnalyticsOverview } from '../../../utils/analytics-overview'
import { throwApiError } from '../../../utils/errors'
import { getSqlite } from '../../../db/client'
import { requireStaff } from '../../../utils/staff-guard'

const date = z.string().trim().transform(parseRuOrIsoDateToYmd).pipe(z.string())
const analyticsFilter = z
  .strictObject({
    campaignId: z.string().trim().min(1).max(100).optional(),
    period: z.enum(['today', '7d', '30d', 'all']).default('30d'),
    from: date.optional(),
    to: date.optional(),
  })
  .refine(({ from, to }) => !from || !to || from <= to)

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
    fromMs = mskDateStartMs(formatMskDateYmd(nowMs - 6 * 86_400_000))
  } else if (period === '30d') {
    fromMs = mskDateStartMs(formatMskDateYmd(nowMs - 29 * 86_400_000))
  }

  return readAnalyticsOverview(getSqlite(), { campaignId, fromMs, toMs, nowMs })
})
