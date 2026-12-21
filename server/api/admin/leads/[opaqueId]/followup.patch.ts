import { appendFollowUpNote } from '../../../../../shared/domain/follow-up'
import { formatMskDateTimeRu } from '../../../../../shared/domain/msk'
import { updateLeadFollowUpSchema } from '../../../../../shared/schemas/admin'
import { getSqlite } from '../../../../db/client'
import { writeAuditLog } from '../../../../utils/audit'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const opaqueId = getRouterParam(event, 'opaqueId')
  const body = await parseBodyOrThrow(event, updateLeadFollowUpSchema)

  const sqlite = getSqlite()
  return sqlite
    .transaction(() => {
      const lead = sqlite
        .prepare(
          'SELECT id, follow_up_status, follow_up_note, erased_at_ms FROM leads WHERE opaque_id = ?'
        )
        .get(opaqueId) as
        | {
            id: string
            follow_up_status: string
            follow_up_note: string | null
            erased_at_ms: number | null
          }
        | undefined

      if (!lead) {
        throwApiError(event, {
          statusCode: 404,
          code: 'LEAD_NOT_FOUND',
          message: 'Заявка не найдена.',
        })
      }
      if (lead.erased_at_ms !== null) {
        throwApiError(event, {
          statusCode: 409,
          code: 'LEAD_ERASED',
          message: 'Персональные данные по этой заявке удалены по 152-ФЗ.',
        })
      }

      // INV-9.2: Updating follow-up status (including LOST) NEVER auto-voids an ISSUED entitlement.
      const nextStatus = body.followUpStatus ?? lead.follow_up_status
      if (body.followUpStatus !== undefined && nextStatus !== lead.follow_up_status) {
        if (nextStatus === 'BOOKED')
          sqlite
            .prepare('UPDATE journeys SET booked_ms=coalesce(booked_ms,?) WHERE lead_id=?')
            .run(Date.now(), lead.id)
        if (nextStatus === 'CONTACTED')
          sqlite
            .prepare('UPDATE journeys SET contacted_ms=coalesce(contacted_ms,?) WHERE lead_id=?')
            .run(Date.now(), lead.id)
        if (nextStatus === 'WON' || lead.follow_up_status === 'WON')
          sqlite
            .prepare(
              'UPDATE journeys SET visited_ms=?,visited_by=?,visited_source=? WHERE lead_id=?'
            )
            .run(
              nextStatus === 'WON' ? Date.now() : null,
              nextStatus === 'WON' ? user.id : null,
              nextStatus === 'WON' ? 'manual' : null,
              lead.id
            )
      }
      if (body.followUpNote) {
        sqlite
          .prepare('UPDATE leads SET follow_up_status = ?, follow_up_note = ? WHERE id = ?')
          .run(
            nextStatus,
            appendFollowUpNote(
              lead.follow_up_note,
              formatMskDateTimeRu(Date.now()) + ' · ' + body.followUpNote
            ),
            lead.id
          )
      } else {
        sqlite
          .prepare('UPDATE leads SET follow_up_status = ? WHERE id = ?')
          .run(nextStatus, lead.id)
      }

      writeAuditLog(sqlite, {
        category: 'ACCESS',
        action: 'LEAD_FOLLOWUP_UPDATE',
        actorUserId: user.id,
        actorRole: user.role,
        entityType: 'lead',
        entityId: lead.id,
        diff: {
          prevFollowUpStatus: lead.follow_up_status,
          nextFollowUpStatus: nextStatus,
          noteUpdated: Boolean(body.followUpNote),
        },
      })
      return { ok: true, followUpStatus: nextStatus }
    })
    .immediate()
})
