import { randomInt, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { normalizeTelegramChatIds } from '../../shared/domain/telegram'
import type { SqliteClient } from '../db/client'
import { getAppEnv } from './env'
import { logger } from './logger'
import { getClinicSettingsRow, safeJsonParse } from './campaign-mapper'

export type TelegramEventType = 'LEAD_WON' | 'LOW_STOCK' | 'EXHAUSTED' | 'TEST'

/** Exponential backoff schedule: 30s -> 2m -> 10m -> 30m */
const RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 1_800_000] as const

/** Never return provider responses or legacy outbox errors to the staff client. */
export function telegramFailureHint(status: number | null) {
  switch (status) {
    case 400:
      return 'Проверьте адрес чата и добавьте в него бота клиники.'
    case 401:
      return 'Бот не авторизован. Попросите администратора проверить подключение на сервере.'
    case 403:
      return 'У бота нет доступа к чату. Проверьте его права на отправку сообщений.'
    case 429:
      return 'Telegram ограничил частоту отправки. Повторите попытку позже.'
    default:
      return 'Telegram не подтвердил доставку. Проверьте подключение и повторите попытку.'
  }
}

export function getConfiguredTelegramChatIds(
  sqlite: SqliteClient,
  settings = getClinicSettingsRow(sqlite)
): {
  enabled: boolean
  chatIds: string[]
} {
  const ids = safeJsonParse<unknown>(settings.telegram_chat_ids_json, [])
  return {
    enabled: Boolean(settings.telegram_enabled),
    chatIds: Array.isArray(ids)
      ? normalizeTelegramChatIds(ids.filter((id) => typeof id === 'string'))
      : [],
  }
}

/** Call inside the same transaction as a recipient change. Never replay a removed chat's backlog. */
export function cancelRemovedTelegramDeliveries(
  sqlite: SqliteClient,
  chatIds: string[],
  nowMs: number
) {
  return sqlite
    .prepare(
      `UPDATE telegram_deliveries
     SET status='CANCELLED', payload_text='[CANCELLED]', last_error=NULL, updated_at_ms=?
     WHERE status IN ('PENDING','FAILED') AND lower(chat_id) NOT IN (SELECT value FROM json_each(?))`
    )
    .run(nowMs, JSON.stringify(chatIds)).changes
}

export function formatLowStockTelegramText(params: {
  campaignName: string
  sectorLabel: string
  remaining: number
  stockCap: number
  campaignId: string
  appOrigin: string
}): string {
  const base = params.appOrigin.replace(/\/$/, '')
  const heading =
    params.remaining <= 0
      ? `Сектор «${params.sectorLabel}» полностью разобран`
      : `Заканчивается тираж сектора «${params.sectorLabel}»`
  return [
    heading,
    '',
    `Акция: ${params.campaignName}`,
    `Остаток: ${params.remaining} из ${params.stockCap}`,
    '',
    `Настроить акцию: ${base}/admin/campaigns/${params.campaignId}/edit`,
  ].join('\n')
}

export function formatExhaustedTelegramText(params: {
  campaignName: string
  campaignId: string
  appOrigin: string
}): string {
  const base = params.appOrigin.replace(/\/$/, '')
  return [
    'Подарки акции закончились',
    '',
    `Акция: ${params.campaignName}`,
    'Гости увидят, что подарков больше нет, пока вы не пополните лимиты.',
    '',
    `Управление акцией: ${base}/admin/campaigns/${params.campaignId}/edit`,
  ].join('\n')
}

/**
 * Inserts one or more PENDING outbox rows inside the caller's SQLite transaction.
 */
export function enqueueTelegramDeliveries(
  sqlite: SqliteClient,
  params: {
    eventType: TelegramEventType
    chatIds: string[]
    payloadText: string
    leadId?: string | null
    campaignId?: string | null
    nowMs?: number
  }
): string[] {
  const now = params.nowMs ?? Date.now()
  const ids: string[] = []
  const stmt = sqlite.prepare(
    `INSERT INTO telegram_deliveries
       (id, event_type, lead_id, campaign_id, chat_id, payload_text, status, attempt_count, max_attempts, next_attempt_at_ms, created_at_ms, updated_at_ms)
     VALUES (?, ?, ?, ?, ?, ?, 'PENDING', 0, ?, ?, ?, ?)`
  )

  for (const chatId of normalizeTelegramChatIds(params.chatIds)) {
    const id = randomUUID()
    stmt.run(
      id,
      params.eventType,
      params.leadId ?? null,
      params.campaignId ?? null,
      chatId,
      params.payloadText,
      RETRY_DELAYS_MS.length + 1,
      now,
      now,
      now
    )
    ids.push(id)
  }

  return ids
}

interface TelegramSendResult {
  ok: boolean
  httpStatus: number | null
  errorMessage?: string
  retryAfterSec?: number
  /** Configuration problem that a retry cannot fix. */
  unrecoverable?: boolean
}

const telegramReply = z.object({
  ok: z.boolean().optional(),
  parameters: z
    .object({
      retry_after: z.int().positive().max(86_400).optional(),
    })
    .optional(),
})

export async function sendTelegramBotMessage(
  chatId: string,
  text: string,
  opts?: { botToken?: string; apiBaseUrl?: string; fetchFn?: typeof fetch }
): Promise<TelegramSendResult> {
  const env = getAppEnv()
  const botToken = opts?.botToken ?? env.TELEGRAM_BOT_TOKEN
  const apiBase = (opts?.apiBaseUrl ?? env.TELEGRAM_API_BASE_URL).replace(/\/$/, '')
  const fetchFn = opts?.fetchFn ?? fetch

  if (!botToken) {
    return {
      ok: false,
      httpStatus: null,
      errorMessage: 'TELEGRAM_BOT_TOKEN не настроен на сервере',
      unrecoverable: true,
    }
  }

  try {
    const res = await fetchFn(`${apiBase}/bot${botToken}/sendMessage`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    })

    const reply = telegramReply.safeParse(await res.json().catch(() => null))
    if (res.ok && reply.success && reply.data.ok === true) {
      return { ok: true, httpStatus: res.status }
    }

    return {
      ok: false,
      httpStatus: res.status,
      errorMessage: res.ok ? 'Telegram не подтвердил отправку' : 'HTTP ' + res.status,
      retryAfterSec: reply.success ? reply.data.parameters?.retry_after : undefined,
    }
  } catch {
    return {
      ok: false,
      httpStatus: null,
      errorMessage: 'Ошибка соединения с Telegram',
    }
  }
}

interface PendingDeliveryRow {
  id: string
  lead_id: string | null
  chat_id: string
  payload_text: string
  attempt_count: number
  max_attempts: number
}

// The outbox poller and staff retries run in the same Nitro process (ADR-001).
const inFlight = new Map<string, string | null>()

export function isSendingLeadNotification(leadId: string) {
  for (const activeLead of inFlight.values()) {
    if (activeLead === leadId) return true
  }
  return false
}

/**
 * Processes due PENDING rows in telegram_deliveries with at-least-once semantics (A10),
 * 429 Retry-After respect, and exponential backoff.
 */
export async function processPendingTelegramDeliveries(
  sqlite: SqliteClient,
  opts?: {
    signal?: AbortSignal
    limit?: number
    leadId?: string
    nowMs?: number
    botToken?: string
    apiBaseUrl?: string
    fetchFn?: typeof fetch
  }
): Promise<{ processed: number; sent: number; failed: number; rescheduled: number }> {
  const nowMs = opts?.nowMs ?? Date.now()
  const limit = opts?.limit ?? 10

  const config = getConfiguredTelegramChatIds(sqlite)
  if (!config.enabled) return { processed: 0, sent: 0, failed: 0, rescheduled: 0 }
  const due = opts?.leadId
    ? (sqlite
        .prepare(
          `SELECT id, lead_id, chat_id, payload_text, attempt_count, max_attempts
           FROM telegram_deliveries
           WHERE status = 'PENDING' AND next_attempt_at_ms <= ? AND lead_id = ?
           ORDER BY created_at_ms ASC
           LIMIT ?`
        )
        .all(nowMs, opts.leadId, limit) as PendingDeliveryRow[])
    : (sqlite
        .prepare(
          `SELECT id, lead_id, chat_id, payload_text, attempt_count, max_attempts
           FROM telegram_deliveries
           WHERE status = 'PENDING' AND next_attempt_at_ms <= ?
           ORDER BY created_at_ms ASC
           LIMIT ?`
        )
        .all(nowMs, limit) as PendingDeliveryRow[])

  let sent = 0
  let failed = 0
  let rescheduled = 0

  const markSent = sqlite.prepare(
    `UPDATE telegram_deliveries
     SET status = 'SENT', attempt_count = ?, sent_at_ms = ?, last_http_status = ?, last_error = NULL, updated_at_ms = ?
     WHERE id = ? AND status = 'PENDING'`
  )
  const markRetry = sqlite.prepare(
    `UPDATE telegram_deliveries
     SET status = 'PENDING', attempt_count = ?, next_attempt_at_ms = ?, last_http_status = ?, last_error = ?, updated_at_ms = ?
     WHERE id = ? AND status = 'PENDING'`
  )
  const markFailed = sqlite.prepare(
    `UPDATE telegram_deliveries
     SET status = 'FAILED', attempt_count = ?, last_http_status = ?, last_error = ?, updated_at_ms = ?
     WHERE id = ? AND status = 'PENDING'`
  )

  // Erasure or a settings change can occur while the previous fetch is in flight.
  const stillPending = sqlite.prepare(
    `SELECT 1 FROM telegram_deliveries WHERE id=? AND status='PENDING'
     AND attempt_count=? AND next_attempt_at_ms<=?
     AND (SELECT telegram_enabled FROM clinic_settings WHERE id=1)=1`
  )
  for (const row of due) {
    if (opts?.signal?.aborted) break
    if (inFlight.has(row.id) || !stillPending.get(row.id, row.attempt_count, nowMs)) continue
    const { chatIds } = getConfiguredTelegramChatIds(sqlite)
    if (!chatIds.includes(row.chat_id.toLowerCase())) {
      cancelRemovedTelegramDeliveries(sqlite, chatIds, nowMs)
      continue
    }
    const nextAttemptCount = row.attempt_count + 1
    inFlight.set(row.id, row.lead_id)
    let result: TelegramSendResult
    try {
      result = await sendTelegramBotMessage(row.chat_id, row.payload_text, opts)
    } finally {
      inFlight.delete(row.id)
    }
    const finishedMs = opts?.nowMs ?? Date.now()

    if (result.ok) {
      sent += markSent.run(
        nextAttemptCount,
        finishedMs,
        result.httpStatus,
        finishedMs,
        row.id
      ).changes
      continue
    }

    if (result.unrecoverable || nextAttemptCount >= row.max_attempts) {
      const { changes } = markFailed.run(
        nextAttemptCount,
        result.httpStatus,
        result.errorMessage ?? 'Delivery failed',
        finishedMs,
        row.id
      )
      if (!changes) continue
      failed += changes
      logger.warn({ deliveryId: row.id, httpStatus: result.httpStatus }, 'Telegram delivery failed')
    } else {
      // Stagger retries after an outage. Respect the explicit Telegram cooldown when supplied.
      const baseDelay = RETRY_DELAYS_MS[Math.min(nextAttemptCount - 1, RETRY_DELAYS_MS.length - 1)]!
      const delayMs = result.retryAfterSec
        ? result.retryAfterSec * 1000
        : baseDelay + randomInt(Math.ceil(baseDelay / 5))
      rescheduled += markRetry.run(
        nextAttemptCount,
        finishedMs + delayMs,
        result.httpStatus,
        result.errorMessage ?? 'Transient error',
        finishedMs,
        row.id
      ).changes
    }
  }

  return { processed: sent + failed + rescheduled, sent, failed, rescheduled }
}
