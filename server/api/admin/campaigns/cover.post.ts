import { linkCoverSchema } from '../../../../shared/schemas/campaign'
import { parseBodyOrThrow } from '../../../utils/errors'
import { renderCampaignCover } from '../../../utils/og-image'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const input = await parseBodyOrThrow(event, linkCoverSchema)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'Content-Type', 'image/jpeg')
  return renderCampaignCover(input)
})
