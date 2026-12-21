import { z } from 'zod'
import { campaignChanges } from '../../../../../shared/domain/campaign-changes'
import { getSqlite } from '../../../../db/client'
import type { DbCampaignRow } from '../../../../utils/campaign-mapper'
import {
  applyCampaignPayloadLive,
  loadAdminCampaignDetail,
} from '../../../../utils/campaign-service'
import { parseBodyOrThrow, throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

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

  const { editRevision } = await parseBodyOrThrow(
    event,
    z.strictObject({ editRevision: z.number().int().positive() })
  )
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
          message: 'Завершённую акцию нельзя опубликовать повторно. Дублируйте её в черновик.',
        })
      }

      const current = loadAdminCampaignDetail(sqlite, id)!
      if (
        existing.edit_revision !== editRevision ||
        (existing.status !== 'DRAFT' && !current.hasPendingDraft)
      ) {
        throwApiError(event, {
          statusCode: 409,
          code: 'STALE_REVISION',
          message: 'Черновик изменился. Обновите страницу и сравните правки.',
        })
      }
      const payload = current.editor
      if (existing.status !== 'DRAFT' && !campaignChanges(current.live, payload).length)
        throwApiError(event, {
          statusCode: 409,
          code: 'NO_CHANGES',
          message: 'Эта версия уже опубликована.',
        })

      // A paused campaign takes the new version but stays paused: resuming is its own, audited action.
      const isPaused = existing.status === 'PAUSED'
      const isLiveUpdate = existing.status === 'ACTIVE' || isPaused
      const res = applyCampaignPayloadLive(sqlite, {
        campaignId: id,
        payload,
        actorUserId: user.id,
        actorRole: user.role,
        auditAction: isLiveUpdate ? 'CAMPAIGN_UPDATE_LIVE' : 'CAMPAIGN_PUBLISH',
        nextStatus: isPaused ? 'PAUSED' : 'ACTIVE',
      })

      if (!res.ok) {
        throwApiError(event, {
          statusCode: 422,
          code: 'PUBLISH_BLOCKED',
          message:
            res.validation.issues[0]?.message || 'Нельзя опубликовать акцию — исправьте ошибки.',
          details: res.validation.issues,
        })
      }

      return {
        campaign: loadAdminCampaignDetail(sqlite, id),
      }
    })
    .immediate()
})
