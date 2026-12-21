import { parseBodyOrThrow } from '../../../utils/errors'
import { leadFilters } from '../../../utils/leads-query'
import { serializeFormulaSafeCsv } from '../../../../shared/domain/export-safety'
import { formatMskDateYmd } from '../../../../shared/domain/msk'
import { getSqlite } from '../../../db/client'
import { writeAuditLog } from '../../../utils/audit'
import { exportLeads } from '../../../utils/leads-export'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const q = await parseBodyOrThrow(event, leadFilters)
  const sqlite = getSqlite()

  const { headers, rows } = exportLeads(sqlite, q)
  const { csv, rowCount } = serializeFormulaSafeCsv(headers, rows)

  writeAuditLog(sqlite, {
    category: 'ACCESS',
    action: 'EXPORT_CSV',
    actorUserId: user.id,
    actorRole: user.role,
    entityType: 'leads',
    entityId: 'export_csv',
    diff: { rowCount, filtered: !!q.campaignId },
  })

  const stamp = formatMskDateYmd(Date.now())
  setResponseHeader(event, 'Content-Type', 'text/csv; charset=utf-8')
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="reme-leads-${stamp}.csv"`)
  return csv
})
