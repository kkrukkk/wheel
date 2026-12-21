import pino from 'pino'
import { attributionKeys } from '../../shared/domain/attribution'
import { getAppEnv } from './env'

const PRIVATE_FIELDS = [
  'phone',
  'phone_number',
  'newPassword',
  'currentPassword',
  'clientIp',
  'ip',
  'ip_address',
  'chatId',
  'telegramChatIds',
  'botToken',
  'canonicalPhone',
  'canonical_phone',
  'name',
  'displayName',
  'display_name',
  'customerName',
  'email',
  'messenger',
  'password',
  'totpCode',
  'backupCode',
  'idempotencyKey',
  'recoverySecret',
  'token',
  'secret',
  'cookie',
  'authorization',
  'code',
  'attribution',
  'customFields',
  'query',
  'body',
  'customer_name',
  'phoneFormatted',
  'companyWebsite',
  'lead',
  'consentSnapshot',
  'session',
  'userAgent',
  'ipAddress',
  'otp',
  'recoveryToken',
  'accessToken',
  'accountHash',
  'recipient',
  'startHash',
  'chat_id',
  'user_id',
  'payload',
  'contact',
  'vcf_info',
  'refreshToken',
  'apiKey',
  'message',
  'reason',
  'note',
  'altchaPayload',
  'attribution_json',
  'entryUrl',
  'referrer',
  'journey',
  ...new Set([...Object.keys(attributionKeys), ...Object.values(attributionKeys)]),
]
const REDACTED_PATHS = [
  'req.headers',
  'res.headers["set-cookie"]',
  'req.url',
  'err',
  ...PRIVATE_FIELDS.flatMap((field) => [field, '*.' + field, '*.*.' + field]),
]

export function createAppLogger(
  destination: pino.DestinationStream,
  level = getAppEnv().LOG_LEVEL
) {
  return pino(
    {
      level,
      redact: {
        paths: REDACTED_PATHS,
        censor: '[REDACTED]',
      },
    },
    destination
  )
}

export const logger = createAppLogger(process.stdout)

/** Name and code of a caught error. Messages are left out: driver errors may quote data. */
export function errorFields(err: unknown): { errName?: string; errCode?: string } {
  const e = err as { name?: unknown; code?: unknown } | null
  return {
    errName: typeof e?.name === 'string' ? e.name : undefined,
    errCode: typeof e?.code === 'string' ? e.code : undefined,
  }
}
