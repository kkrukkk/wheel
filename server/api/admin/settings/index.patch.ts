import { isIP } from 'node:net'
import { reviewLinks } from '../../../../shared/domain/after-visit'
import { isSqnsUrl } from '../../../../shared/domain/sqns'
import { updateClinicSettingsSchema } from '../../../../shared/schemas/admin'
import { getSqlite } from '../../../db/client'
import { writeAuditLog } from '../../../utils/audit'
import { getClinicSettingsRow, safeJsonParse } from '../../../utils/campaign-mapper'
import { isLoopbackIp } from '../../../utils/client-ip'
import { parseBodyOrThrow, throwApiError } from '../../../utils/errors'
import { requireStaff } from '../../../utils/staff-guard'
import { cancelRemovedTelegramDeliveries } from '../../../utils/telegram-outbox'
import { retentionConflict } from '../../../utils/retention'

export default defineEventHandler(async (event) => {
  const { user, clientIp } = await requireStaff(event, { roles: ['admin_marketer'] })
  const body = await parseBodyOrThrow(event, updateClinicSettingsSchema)
  const sqlite = getSqlite()

  if (body.defaultSqnsBookingUrl && !isSqnsUrl(body.defaultSqnsBookingUrl)) {
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_SQNS_URL',
      message: 'Укажите адрес записи на https://sqns.ru или его поддомене.',
    })
  }

  return sqlite
    .transaction(() => {
      const current = getClinicSettingsRow(sqlite)
      if (current.updated_at_ms !== body.revision) {
        throwApiError(event, {
          statusCode: 409,
          code: 'SETTINGS_CHANGED',
          message:
            'Настройки изменились в другой вкладке. Обновите страницу и проверьте изменения.',
        })
      }
      const nowMs = Math.max(Date.now(), current.updated_at_ms + 1)
      const nextEnabled =
        body.telegramEnabled !== undefined
          ? body.telegramEnabled
            ? 1
            : 0
          : current.telegram_enabled
      const nextChatIds =
        body.telegramChatIds !== undefined
          ? JSON.stringify(body.telegramChatIds)
          : current.telegram_chat_ids_json
      const nextYm =
        body.yandexMetricaId !== undefined ? body.yandexMetricaId.trim() : current.yandex_metrica_id
      const nextVk = body.vkPixelId !== undefined ? body.vkPixelId.trim() : current.vk_pixel_id
      const nextSqns =
        body.defaultSqnsBookingUrl !== undefined
          ? body.defaultSqnsBookingUrl.trim()
          : current.default_sqns_booking_url
      const nextIpAllowlist =
        body.clinicIpAllowlist !== undefined
          ? body.clinicIpAllowlist.trim()
          : current.clinic_ip_allowlist
      if (body.clinicIpAllowlist !== undefined && nextIpAllowlist) {
        const entries = nextIpAllowlist
          .split(/[\s,;]+/)
          .map((s) => s.trim())
          .filter(Boolean)
        const invalidEntry = entries.find((entry) => isIP(entry) === 0)
        if (invalidEntry) {
          throwApiError(event, {
            statusCode: 400,
            code: 'INVALID_IP_ALLOWLIST',
            message:
              'Укажите корректные IPv4/IPv6-адреса через запятую или с новой строки (подсети CIDR не поддерживаются).',
          })
        }
        if (!isLoopbackIp(clientIp) && !entries.includes(clientIp)) {
          throwApiError(event, {
            statusCode: 400,
            code: 'IP_SELF_LOCKOUT',
            message: `Добавьте свой текущий IP-адрес (${clientIp}) в список, чтобы не потерять доступ к кабинету.`,
          })
        }
      }
      const nextRetention =
        body.dataRetentionDays !== undefined ? body.dataRetentionDays : current.data_retention_days

      const nextReviewLinks = body.reviewLinks
        ? JSON.stringify(body.reviewLinks)
        : current.review_links_json

      if (
        nextEnabled &&
        !safeJsonParse<string[]>(nextChatIds, []).length &&
        (body.telegramEnabled !== undefined || body.telegramChatIds !== undefined)
      ) {
        throwApiError(event, {
          statusCode: 400,
          code: 'NO_CHAT_ID',
          message: 'Укажите хотя бы один чат для уведомлений или выключите отправку.',
        })
      }
      if (nextRetention < current.data_retention_days) {
        const conflict = retentionConflict(sqlite, nextRetention)
        if (conflict)
          throwApiError(event, { statusCode: 409, code: 'RETENTION_CONFLICT', message: conflict })
      }
      sqlite
        .prepare(
          `UPDATE clinic_settings
       SET telegram_enabled = ?,
           telegram_chat_ids_json = ?,
           yandex_metrica_id = ?,
           vk_pixel_id = ?,
           default_sqns_booking_url = ?,
           clinic_ip_allowlist = ?,
           data_retention_days = ?,
           review_links_json = ?,
           updated_at_ms = ?
       WHERE id = 1`
        )
        .run(
          nextEnabled,
          nextChatIds,
          nextYm,
          nextVk,
          nextSqns,
          nextIpAllowlist,
          nextRetention,
          nextReviewLinks,
          nowMs
        )

      const recipientsChanged =
        body.telegramChatIds !== undefined && nextChatIds !== current.telegram_chat_ids_json
      const cancelled = !nextEnabled
        ? cancelRemovedTelegramDeliveries(sqlite, [], nowMs)
        : recipientsChanged && body.telegramChatIds
          ? cancelRemovedTelegramDeliveries(sqlite, body.telegramChatIds, nowMs)
          : 0
      if (recipientsChanged) {
        sqlite
          .prepare(
            'UPDATE clinic_settings SET last_telegram_test_at_ms=NULL, last_telegram_test_status=NULL WHERE id=1'
          )
          .run()
      }
      writeAuditLog(sqlite, {
        category: 'CONFIG',
        action: 'SETTINGS_UPDATE',
        actorUserId: user.id,
        actorRole: user.role,
        entityType: 'clinic_settings',
        entityId: '1',
        diff: {
          telegramEnabled: Boolean(nextEnabled),
          chatCount: safeJsonParse<string[]>(nextChatIds, []).length,
          cancelledDeliveries: cancelled,
          dataRetentionDays: nextRetention,
          reviewLinks: reviewLinks(safeJsonParse(nextReviewLinks, {})).length,
        },
        createdAtMs: nowMs,
      })
      return { ok: true, revision: nowMs }
    })
    .immediate()
})
