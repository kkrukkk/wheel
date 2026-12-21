import { z } from 'zod'
import { getSqlite } from '../../../../db/client'
import { changeCampaignState } from '../../../../utils/campaign-lifecycle'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const staff = await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id') ?? ''
  // A campaign the restore script paused resumes only after the operator confirms reconciliation.
  const body = await parseBodyOrThrow(
    event,
    z.strictObject({ confirmAfterRestore: z.literal(true) }).optional()
  )
  const result = changeCampaignState(getSqlite(), id, 'resume', staff, undefined, {
    confirmAfterRestore: body?.confirmAfterRestore === true,
  })
  if ('error' in result) throwApiError(event, result.error)
  return result
})
