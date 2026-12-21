import { getSqlite } from '../../../../db/client'
import { changeCampaignState } from '../../../../utils/campaign-lifecycle'
import { throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id') ?? ''
  const result = changeCampaignState(getSqlite(), id, 'pause', staff)
  if ('error' in result) throwApiError(event, result.error)
  return result
})
