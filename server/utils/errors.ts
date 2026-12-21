import { randomUUID } from 'node:crypto'
import type { H3Event } from 'h3'
import { ZodError } from 'zod'
import {
  describeIssueRu,
  lowerFirst,
  summarizeEditorIssue,
  type FieldIssueLike,
} from '../../shared/domain/field-errors'

/**
 * The write lock stayed taken past busy_timeout. Nothing was committed, so the guest may simply
 * press again with the same idempotency key: a calm 503, never a 500.
 */
export function isSqliteBusy(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code
  return code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED'
}

export const SERVICE_BUSY = {
  statusCode: 503,
  code: 'SERVICE_BUSY',
  message: 'Сервис ненадолго занят. Нажмите ещё раз, это безопасно.',
} as const

export interface ApiErrorOptions {
  statusCode: number
  code: string
  message: string
  details?: unknown
}

export function getRequestId(event: H3Event): string {
  const existing = event.context.requestId
  if (typeof existing === 'string' && existing) return existing
  const id = randomUUID()
  event.context.requestId = id
  return id
}

/**
 * Throws a uniform Nitro HTTP error with shape `{ error: { code, message, details?, requestId } }`.
 * Never leaks stack traces or raw SQL errors.
 */
export function throwApiError(event: H3Event, opts: ApiErrorOptions): never {
  event.context.apiError = opts
  throw createError({
    statusCode: opts.statusCode,
    statusMessage: opts.code,
    message: opts.message,
  })
}

/** Labels of the smaller admin and public forms; the constructor has its own map in shared. */
const FORM_FIELD_LABELS: Record<string, string> = {
  name: 'Имя',
  email: 'Рабочая почта',
  password: 'Пароль',
  newPassword: 'Новый пароль',
  role: 'Роль',
  phone: 'Телефон',
  messenger: 'Telegram или MAX',
  visitType: 'Тип визита',
  reason: 'Причина',
  note: 'Комментарий',
  newExpiresDate: 'Новая дата окончания',
  followUpStatus: 'Статус обработки',
  followUpNote: 'Заметка',
  telegramChatIds: 'Чаты Telegram',
  yandexMetricaId: 'Номер счётчика Яндекс Метрики',
  vkPixelId: 'Номер пикселя VK',
  defaultSqnsBookingUrl: 'Ссылка на онлайн-запись SQNS',
  clinicIpAllowlist: 'IP-адреса клиники',
  dataRetentionDays: 'Срок хранения данных',
}

/** `editor`: a constructor payload, so the message names the tab and field to open. */
export type ZodErrorScope = 'editor' | 'form'

function formatZodIssueRu(issue: FieldIssueLike, scope: ZodErrorScope = 'form'): string {
  if (scope === 'editor') return summarizeEditorIssue(issue)
  const text = describeIssueRu(issue)
  if (text === issue.message) return text
  const key = [...issue.path].reverse().find((part) => typeof part === 'string')
  const label = typeof key === 'string' ? FORM_FIELD_LABELS[key] : undefined
  return label ? `${label}: ${lowerFirst(text)}` : text
}

/** The first problem of a failed parse, in Russian: library English never reaches staff. */
export function formatZodErrorRu(err: ZodError, scope: ZodErrorScope = 'form'): string {
  const first = err.issues[0]
  return first
    ? formatZodIssueRu(first as FieldIssueLike, scope)
    : 'Проверьте корректность заполненных данных.'
}

/** Field paths with Russian messages, so a client can point at each field. */
export function zodIssueDetails(err: ZodError, scope: ZodErrorScope = 'form') {
  return err.issues.map((issue) => ({
    path: issue.path.join('.'),
    message:
      scope === 'editor'
        ? describeIssueRu(issue as FieldIssueLike)
        : formatZodIssueRu(issue as FieldIssueLike, scope),
  }))
}

export async function parseBodyOrThrow<T>(
  event: H3Event,
  schema: { parse: (input: unknown) => T },
  scope: ZodErrorScope = 'form'
): Promise<T> {
  try {
    const raw = await readBody(event)
    return schema.parse(raw)
  } catch (err) {
    if (err instanceof ZodError) {
      throwApiError(event, {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        message: formatZodErrorRu(err, scope),
        details: zodIssueDetails(err, scope),
      })
    }
    throwApiError(event, {
      statusCode: 400,
      code: 'INVALID_BODY',
      message: 'Некорректный формат запроса.',
    })
  }
}
