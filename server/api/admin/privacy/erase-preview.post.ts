import { dsarPhoneLookupSchema } from '../../../../shared/schemas/admin'
import { getSqlite } from '../../../db/client'
import { getErasurePreview } from '../../../utils/erasure-preview'
import { parseBodyOrThrow } from '../../../utils/errors'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const { phone } = await parseBodyOrThrow(event, dsarPhoneLookupSchema)
  return getErasurePreview(getSqlite(), phone).preview
})
