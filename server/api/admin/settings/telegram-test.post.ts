import { randomUUID } from 'node:crypto'
import { formatMskDateTimeRu } from '../../../../shared/domain/msk'
import { getSqlite } from '../../../db/client'
import { writeAuditLog } from '../../../utils/audit'
import { parseBodyOrThrow, throwApiError } from '../../../utils/errors'
import { settingsRevisionSchema } from '../../../../shared/schemas/admin'
import { getClinicSettingsRow } from '../../../utils/campaign-mapper'
import { getAppEnv } from '../../../utils/env'
import { requireStaff } from '../../../utils/staff-guard'
import {
  getConfiguredTelegramChatIds,
  sendTelegramBotMessage,
  telegramFailureHint,
} from '../../../utils/telegram-outbox'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const { revision } = await parseBodyOrThrow(event, settingsRevisionSchema)
  const sqlite = getSqlite()
  const checkSettings = () => {
    const row = getClinicSettingsRow(sqlite)
    if (row.updated_at_ms !== revision)
      throwApiError(event, {
        statusCode: 409,
        code: 'SETTINGS_CHANGED',
        message: 'Настройки изменились. Обновите страницу и проверьте получателей.',
      })
    return row
  }
  const tgConfig = getConfiguredTelegramChatIds(sqlite, checkSettings())
  if (!getAppEnv().TELEGRAM_BOT_TOKEN)
    throwApiError(event, {
      statusCode: 409,
      code: 'BOT_NOT_CONFIGURED',
      message: 'На сервере не настроен бот Telegram.',
    })

  if (tgConfig.chatIds.length === 0) {
    throwApiError(event, {
      statusCode: 400,
      code: 'NO_CHAT_ID',
      message: 'Сначала укажите хотя бы один Chat ID и сохраните настройки Telegram.',
    })
  }

  const nowMs = Date.now()
  const text = [
    'Тестовое уведомление Re’Me Clinic Wheel',
    '',
    `Время: ${formatMskDateTimeRu(nowMs)}`,
    'Контакты, промокоды и метки не передаются.',
  ].join('\n')

  const results = []
  let allOk = true

  for (const chatId of tgConfig.chatIds) {
    checkSettings()
    const res = await sendTelegramBotMessage(chatId, text)
    checkSettings()
    if (!res.ok) allOk = false

    sqlite
      .prepare(
        `INSERT INTO telegram_deliveries
           (id, event_type, chat_id, payload_text, status, attempt_count, max_attempts, next_attempt_at_ms, sent_at_ms, last_http_status, last_error, created_at_ms, updated_at_ms)
         VALUES (?, 'TEST', ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        randomUUID(),
        chatId,
        text,
        res.ok ? 'SENT' : 'FAILED',
        nowMs,
        res.ok ? nowMs : null,
        res.httpStatus,
        res.errorMessage ?? null,
        nowMs,
        nowMs
      )

    results.push({
      chatId,
      ok: res.ok,
      error: res.ok ? null : telegramFailureHint(res.httpStatus),
    })
  }

  const statusLabel = allOk ? 'OK' : 'ERROR'
  sqlite
    .transaction(() => {
      checkSettings()
      sqlite
        .prepare(
          'UPDATE clinic_settings SET last_telegram_test_at_ms = ?, last_telegram_test_status = ? WHERE id = 1'
        )
        .run(nowMs, statusLabel)

      writeAuditLog(sqlite, {
        category: 'CONFIG',
        action: 'TELEGRAM_TEST',
        actorUserId: user.id,
        actorRole: user.role,
        entityType: 'clinic_settings',
        entityId: '1',
        diff: { status: statusLabel, testedChats: tgConfig.chatIds.length },
        createdAtMs: nowMs,
      })
    })
    .immediate()

  return {
    ok: allOk,
    status: statusLabel,
    testedAtMsk: formatMskDateTimeRu(nowMs),
    results,
  }
})
