import { LIVE_DRAFT_SAVE_BLOCKERS } from '../../../../shared/domain/campaign-validation'
import { campaignEditorPayloadSchema } from '../../../../shared/schemas/campaign'
import { getSqlite } from '../../../db/client'
import { writeAuditLog } from '../../../utils/audit'
import type { DbCampaignRow } from '../../../utils/campaign-mapper'
import {
  applyCampaignPayloadLive,
  loadAdminCampaignDetail,
  validateCampaignAgainstDb,
} from '../../../utils/campaign-service'
import { parseBodyOrThrow, throwApiError } from '../../../utils/errors'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id')
  if (!id) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }

  const body = await parseBodyOrThrow(event, campaignEditorPayloadSchema, 'editor')
  const sqlite = getSqlite()
  return sqlite
    .transaction(() => {
      const existing = sqlite.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as
        DbCampaignRow | undefined

      if (!existing) {
        throwApiError(event, {
          statusCode: 404,
          code: 'CAMPAIGN_NOT_FOUND',
          message: 'Акция не найдена.',
        })
      }

      if (existing.status === 'ENDED') {
        throwApiError(event, {
          statusCode: 409,
          code: 'CAMPAIGN_ENDED',
          message: 'Завершённую акцию нельзя редактировать — продублируйте её в новый черновик.',
        })
      }

      if (existing.edit_revision !== body.editRevision)
        throwApiError(event, {
          statusCode: 409,
          code: 'STALE_REVISION',
          message: 'Акцию уже изменили. Сверьте её с текущей версией.',
        })
      if (existing.status === 'ACTIVE' || existing.status === 'PAUSED') {
        const validation = validateCampaignAgainstDb(sqlite, id, body)
        const hardBlockers = validation.issues.filter((i) => LIVE_DRAFT_SAVE_BLOCKERS.has(i.code))
        if (hardBlockers.length > 0) {
          throwApiError(event, {
            statusCode: 422,
            code: 'INVARIANT_VIOLATION',
            message: hardBlockers[0]!.message,
            details: hardBlockers,
          })
        }

        const nowMs = Date.now()
        sqlite
          .prepare(
            'UPDATE campaigns SET edit_revision=edit_revision+1,pending_draft_json = ?, updated_at_ms = ? WHERE id = ?'
          )
          .run(JSON.stringify(body), nowMs, id)
        writeAuditLog(sqlite, {
          category: 'CONFIG',
          action: 'CAMPAIGN_DRAFT_SAVE',
          actorUserId: user.id,
          actorRole: user.role,
          entityType: 'campaign',
          entityId: id,
          diff: { slug: body.slug, pendingDraft: true },
          createdAtMs: nowMs,
        })
        return {
          campaign: loadAdminCampaignDetail(sqlite, id),
          validation,
        }
      }

      // Unpublished campaigns only
      const res = applyCampaignPayloadLive(sqlite, {
        campaignId: id,
        payload: body,
        actorUserId: user.id,
        actorRole: user.role,
        auditAction: 'CAMPAIGN_SAVE',
      })

      if (!res.ok) {
        throwApiError(event, {
          statusCode: 422,
          code: 'INVARIANT_VIOLATION',
          message: res.validation.issues[0]?.message || 'Исправьте ошибки настроек акции.',
          details: res.validation.issues,
        })
      }

      return {
        campaign: loadAdminCampaignDetail(sqlite, id),
      }
    })
    .immediate()
})
