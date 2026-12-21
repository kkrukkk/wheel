import { z } from 'zod'
import { getSqlite } from '../../../../db/client'
import { changeCampaignState } from '../../../../utils/campaign-lifecycle'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id') ?? ''
  const body = await parseBodyOrThrow(
    event,
    z.strictObject({ editRevision: z.number().int().positive() }).optional()
  )
  const result = changeCampaignState(getSqlite(), id, 'end', staff, body?.editRevision)
  if ('error' in result) throwApiError(event, result.error)
  return result
})
