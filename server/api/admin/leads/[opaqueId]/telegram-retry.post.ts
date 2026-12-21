import { formatLeadWonTelegramText } from '../../../../../shared/domain/telegram'
import { getSqlite } from '../../../../db/client'
import { writeAuditLog } from '../../../../utils/audit'
import { safeJsonParse, type FrozenTermsSnapshot } from '../../../../utils/campaign-mapper'
import { getAppEnv } from '../../../../utils/env'
import { throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'
import {
  enqueueTelegramDeliveries,
  getConfiguredTelegramChatIds,
  isSendingLeadNotification,
  processPendingTelegramDeliveries,
} from '../../../../utils/telegram-outbox'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const opaqueId = getRouterParam(event, 'opaqueId')
  const sqlite = getSqlite()

  const lead = sqlite
    .prepare(
      `SELECT l.id, l.opaque_id, l.campaign_id, l.erased_at_ms, l.created_at_ms,
              c.name AS campaign_name, e.terms_snapshot_json
       FROM leads l
       JOIN campaigns c ON c.id = l.campaign_id
       JOIN entitlements e ON e.lead_id = l.id
       WHERE l.opaque_id = ?`
    )
    .get(opaqueId) as
    | {
        id: string
        opaque_id: string
        campaign_id: string
        erased_at_ms: number | null
        created_at_ms: number
        campaign_name: string
        terms_snapshot_json: string
      }
    | undefined

  if (!lead) {
    throwApiError(event, { statusCode: 404, code: 'LEAD_NOT_FOUND', message: 'Заявка не найдена.' })
  }
  if (lead.erased_at_ms !== null) {
    throwApiError(event, {
      statusCode: 409,
      code: 'LEAD_ERASED',
      message: 'Повторная отправка невозможна: данные удалены по 152-ФЗ.',
    })
  }
  if (isSendingLeadNotification(lead.id)) {
    throwApiError(event, {
      statusCode: 409,
      code: 'TELEGRAM_IN_PROGRESS',
      message: 'Уведомление уже отправляется. Дождитесь результата.',
    })
  }

  if (!getAppEnv().TELEGRAM_BOT_TOKEN) {
    throwApiError(event, {
      statusCode: 409,
      code: 'BOT_NOT_CONFIGURED',
      message: 'На сервере не настроен бот Telegram.',
    })
  }

  const nowMs = Date.now()
  const tgConfig = getConfiguredTelegramChatIds(sqlite)
  if (!tgConfig.enabled || tgConfig.chatIds.length === 0) {
    throwApiError(event, {
      statusCode: 400,
      code: 'TELEGRAM_NOT_CONFIGURED',
      message: 'Включите уведомления и укажите рабочий чат в настройках клиники.',
    })
  }
  const snap = safeJsonParse<Partial<FrozenTermsSnapshot>>(lead.terms_snapshot_json, {})
  // Rebuild from the safe projection, including retries of pre-migration rows.
  sqlite
    .transaction(() => {
      sqlite
        .prepare(
          "UPDATE telegram_deliveries SET status='CANCELLED', payload_text='[REPLACED]',last_error=NULL,updated_at_ms=? WHERE lead_id=? AND status IN ('FAILED','PENDING')"
        )
        .run(nowMs, lead.id)
      enqueueTelegramDeliveries(sqlite, {
        eventType: 'LEAD_WON',
        chatIds: tgConfig.chatIds,
        leadId: lead.id,
        campaignId: lead.campaign_id,
        payloadText: formatLeadWonTelegramText({
          campaignName: lead.campaign_name,
          prizeTitle: snap.fullTitle || 'Подарок',
          shortLabel: snap.shortLabel || 'Сертификат',
          issuedAtMs: lead.created_at_ms,
          leadOpaqueId: lead.opaque_id,
          appOrigin: getAppEnv().ADMIN_APP_ORIGIN,
        }),
        nowMs,
      })
    })
    .immediate()

  const outcome = await processPendingTelegramDeliveries(sqlite, {
    limit: 10,
    leadId: lead.id,
  })

  writeAuditLog(sqlite, {
    category: 'ACCESS',
    action: 'TELEGRAM_RETRY',
    actorUserId: user.id,
    actorRole: user.role,
    entityType: 'lead',
    entityId: lead.id,
    diff: outcome,
  })

  return { ok: true, ...outcome }
})
