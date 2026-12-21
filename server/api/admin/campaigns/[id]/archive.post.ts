import { z } from 'zod'
import { getSqlite } from '../../../../db/client'
import { changeCampaignState } from '../../../../utils/campaign-lifecycle'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id') ?? ''
  const { archived } = await parseBodyOrThrow(event, z.strictObject({ archived: z.boolean() }))
  const result = changeCampaignState(getSqlite(), id, archived ? 'archive' : 'unarchive', staff)
  if ('error' in result) throwApiError(event, result.error)
  return result
})
