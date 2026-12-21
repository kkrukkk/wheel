import { getSqlite } from '../../db/client'
import { activeCampaign } from '../../utils/public-campaign'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return { activeCampaign: activeCampaign(getSqlite()) }
})
