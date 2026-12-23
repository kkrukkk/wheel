import { getSqlite } from '../../db/client'
import { requireStaff } from '../../utils/staff-guard'
import { readToday } from '../../utils/today'

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  return readToday(getSqlite())
})
