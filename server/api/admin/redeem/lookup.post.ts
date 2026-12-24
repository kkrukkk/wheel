import { z } from 'zod'
import { reviewLinks } from '../../../../shared/domain/after-visit'
import { getClinicSettingsRow, safeJsonParse } from '../../../utils/campaign-mapper'
import { parseBodyOrThrow, throwApiError } from '../../../utils/errors'
import { getSqlite } from '../../../db/client'
import { checkRedeemLookupRateLimit } from '../../../utils/rate-limit'
import { lookupCertificates, recordLookupAccess } from '../../../utils/redeem-lookup'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer', 'reception'] })
  const limit = checkRedeemLookupRateLimit(user.id)
  if (!limit.allowed) {
    setResponseHeader(event, 'Retry-After', limit.retryAfterSec)
    throwApiError(event, {
      statusCode: 429,
      code: 'RATE_LIMITED',
      message: 'Слишком много поисков подряд. Повторите через несколько минут.',
    })
  }
  const query = await parseBodyOrThrow(
    event,
    z.object({
      q: z.string().trim().max(100),
      phone: z.string().trim().max(32).default(''),
      candidateId: z.string().trim().min(1).max(100).optional(),
    })
  )

  const sqlite = getSqlite()
  const result = lookupCertificates(sqlite, query)
  recordLookupAccess(sqlite, result.matches, { id: user.id, role: user.role })
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  const reviews = reviewLinks(safeJsonParse(getClinicSettingsRow(sqlite).review_links_json, {}))
  return { ...result, reviews: reviews.length > 0 }
})
