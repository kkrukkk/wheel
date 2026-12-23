import { parseBodyOrThrow } from '../../../utils/errors'
import { leadFilters } from '../../../../shared/schemas/admin'
import writeXlsxFile from 'write-excel-file/node'
import { neutralizeSpreadsheetFormula } from '../../../../shared/domain/export-safety'
import { formatMskDateYmd } from '../../../../shared/domain/msk'
import { getSqlite } from '../../../db/client'
import { writeAuditLog } from '../../../utils/audit'
import { exportLeads } from '../../../utils/leads-export'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const q = await parseBodyOrThrow(event, leadFilters)
  const sqlite = getSqlite()

  const { headers, rows, filtered } = exportLeads(sqlite, q)
  const cell = (v: unknown, bold = false) => ({
    value: neutralizeSpreadsheetFormula(v),
    type: String,
    ...(bold ? { fontWeight: 'bold' as const } : {}),
  })

  const data = [headers.map((h) => cell(h, true))]
  for (const row of rows) data.push(row.map((v) => cell(v)))
  const buffer = await writeXlsxFile(data).toBuffer()

  writeAuditLog(sqlite, {
    category: 'ACCESS',
    action: 'EXPORT_XLSX',
    actorUserId: user.id,
    actorRole: user.role,
    entityType: 'leads',
    entityId: 'export_xlsx',
    diff: { rowCount: data.length - 1, filtered },
  })

  const stamp = formatMskDateYmd(Date.now())
  setResponseHeader(
    event,
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )
  setResponseHeader(event, 'Content-Disposition', `attachment; filename="reme-leads-${stamp}.xlsx"`)
  return buffer
})
