import type { SqliteClient } from '../db/client'
import type { AdminCampaignDetailDTO } from '../../shared/schemas/campaign'
import type { ApiErrorOptions } from './errors'
import { loadAdminCampaignDetail, validateCampaignAgainstDb } from './campaign-service'
import { writeAuditLog } from './audit'

type CampaignAction = 'pause' | 'resume' | 'end' | 'archive' | 'unarchive'
type ChangeResult = { campaign: AdminCampaignDetailDTO } | { error: ApiErrorOptions }

function conflict(message: string, code = 'INVALID_STATUS_TRANSITION'): ChangeResult {
  return { error: { statusCode: 409, code, message } }
}

/**
 * The restore script pauses live campaigns when the copy lacks later issues (docs/operations.md).
 * Until a resume follows, stock counts and the participant list may be stale.
 */
function pausedByRestore(sqlite: SqliteClient, id: string) {
  return (
    sqlite
      .prepare(
        `SELECT action FROM audit_logs WHERE entity_type='campaign' AND entity_id=?
           AND action IN ('RESTORE_PAUSED','CAMPAIGN_RESUME') ORDER BY id DESC LIMIT 1`
      )
      .pluck()
      .get(id) === 'RESTORE_PAUSED'
  )
}

/** Recheck the live offer under the same write lock as the state and its audit entry. */
export function changeCampaignState(
  sqlite: SqliteClient,
  id: string,
  action: CampaignAction,
  staff: { user: { id: string; role: string } },
  editRevision?: number,
  options: { confirmAfterRestore?: boolean } = {}
): ChangeResult {
  return sqlite
    .transaction((): ChangeResult => {
      const current = loadAdminCampaignDetail(sqlite, id)
      if (!current)
        return {
          error: { statusCode: 404, code: 'CAMPAIGN_NOT_FOUND', message: 'Акция не найдена.' },
        }

      let { status, isArchived } = current
      let afterRestore = false
      switch (action) {
        case 'archive':
        case 'unarchive':
          // An explicit target is safe to submit twice from separate tabs.
          isArchived = action === 'archive'
          if (isArchived && status === 'ACTIVE') {
            return conflict(
              'Сначала завершите или поставьте на паузу активную акцию.',
              'CANNOT_ARCHIVE_ACTIVE'
            )
          }
          if (isArchived === current.isArchived) return { campaign: current }
          break
        case 'pause':
          if (status !== 'ACTIVE')
            return conflict('Поставить на паузу можно только активную акцию.')
          status = 'PAUSED'
          break
        case 'resume': {
          if (status !== 'PAUSED') return conflict('Возобновить можно только акцию на паузе.')
          afterRestore = pausedByRestore(sqlite, id)
          if (afterRestore && !options.confirmAfterRestore)
            return conflict(
              'Акция остановлена после восстановления из резервной копии. Сверьте остатки подарков и выданные сертификаты с актуальной базой.',
              'RESTORE_REVIEW_REQUIRED'
            )
          const validation = validateCampaignAgainstDb(sqlite, id, current.live)
          if (!validation.ready)
            return {
              error: {
                statusCode: 422,
                code: 'RESUME_BLOCKED',
                message:
                  validation.issues[0]?.message ||
                  'Нельзя возобновить акцию — проверьте сектора и правила.',
                details: validation.issues,
              },
            }
          status = 'ACTIVE'
          isArchived = false
          break
        }
        case 'end':
          if (status !== 'ACTIVE' && status !== 'PAUSED') {
            return conflict('Завершить можно только активную или поставленную на паузу акцию.')
          }
          // Ending discards the draft. Never discard a version the operator hasn't seen.
          if (
            (current.hasPendingDraft || editRevision !== undefined) &&
            current.editor.editRevision !== editRevision
          ) {
            return conflict(
              'Акция изменилась. Проверьте актуальную версию перед завершением.',
              'STALE_REVISION'
            )
          }
          status = 'ENDED'
          break
      }

      const now = Date.now()
      sqlite
        .prepare(
          `UPDATE campaigns
       SET status=@status, is_archived=@archived, updated_at_ms=@now, edit_revision=edit_revision+1,
           pending_draft_json=CASE WHEN @ending THEN NULL ELSE pending_draft_json END
       WHERE id=@id`
        )
        .run({ status, archived: Number(isArchived), ending: Number(action === 'end'), now, id })
      writeAuditLog(sqlite, {
        category: 'CONFIG',
        action: 'CAMPAIGN_' + action.toUpperCase(),
        actorUserId: staff.user.id,
        actorRole: staff.user.role,
        entityType: 'campaign',
        entityId: id,
        diff: {
          prevStatus: current.status,
          nextStatus: status,
          wasArchived: current.isArchived,
          isArchived,
          ...(afterRestore ? { afterRestore: true } : {}),
        },
        createdAtMs: now,
      })
      return { campaign: loadAdminCampaignDetail(sqlite, id)! }
    })
    .immediate()
}
