import { z } from 'zod'
import { CAMPAIGN_STATUSES } from '../../../../shared/constants/domain'
import { getSqlite } from '../../../db/client'
import { listAdminCampaigns } from '../../../utils/campaign-list'
import { requireStaff } from '../../../utils/staff-guard'
import { throwApiError } from '../../../utils/errors'

const querySchema = z.strictObject({
  status: z.enum(['ALL', 'ARCHIVED', ...CAMPAIGN_STATUSES]).optional(),
  q: z.string().trim().max(160).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
})

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const input = querySchema.safeParse(getQuery(event))
  if (!input.success)
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_QUERY',
      message: 'Проверьте фильтры акций.',
    })
  return listAdminCampaigns(getSqlite(), input.data)
})
