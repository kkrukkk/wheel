import { getSqlite } from '../../../db/client'
import { loadAdminCampaignDetail } from '../../../utils/campaign-service'
import { throwApiError } from '../../../utils/errors'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id')
  if (!id) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }

  const campaign = loadAdminCampaignDetail(getSqlite(), id)
  if (!campaign) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }
  return { campaign }
})
