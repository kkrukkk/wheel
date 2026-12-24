import { getSqlite } from '../../db/client'
import { afterVisit } from '../../utils/public-campaign'

export default defineEventHandler((event) => {
  const { c } = getQuery(event)
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return afterVisit(getSqlite(), typeof c === 'string' ? c.trim().toLowerCase() : '')
})
