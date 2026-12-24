import { pluralRu } from './typography'

import type { ValidityMode } from '../constants/domain'

export const DAY_MS = 24 * 60 * 60 * 1000
export const MSK_OFFSET_MS = 3 * 60 * 60 * 1000
const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/
const RU_DATE_REGEX = /^(\d{2})\.(\d{2})\.(\d{4})$/

function validateYmd(year: number, month: number, day: number, raw: string): void {
  const utcMidnight = Date.UTC(year, month - 1, day, 0, 0, 0, 0)
  const check = new Date(utcMidnight)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Non-existent calendar date: ${raw}`)
  }
}

/**
 * Parses YYYY-MM-DD or DD.MM.YYYY into canonical YYYY-MM-DD, returning null if invalid.
 */
export function parseRuOrIsoDateToYmd(input: string | null | undefined): string | null {
  if (!input) return null
  const trimmed = input.trim()
  const iso = DATE_ONLY_REGEX.exec(trimmed)
  if (iso) {
    const y = Number(iso[1])
    const m = Number(iso[2])
    const d = Number(iso[3])
    try {
      validateYmd(y, m, d, trimmed)
      return trimmed
    } catch {
      return null
    }
  }
  const ru = RU_DATE_REGEX.exec(trimmed)
  if (ru) {
    const d = Number(ru[1])
    const m = Number(ru[2])
    const y = Number(ru[3])
    try {
      validateYmd(y, m, d, trimmed)
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    } catch {
      return null
    }
  }
  return null
}

/**
 * Converts YYYY-MM-DD in Europe/Moscow (UTC+3) into start-of-day UTC epoch ms (00:00:00.000+03:00).
 */
export function mskDateStartMs(dateYmd: string): number {
  const match = DATE_ONLY_REGEX.exec(dateYmd)
  if (!match) {
    throw new Error(`Invalid MSK date format (expected YYYY-MM-DD): ${dateYmd}`)
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  validateYmd(year, month, day, dateYmd)
  return Date.UTC(year, month - 1, day, 0, 0, 0, 0) - MSK_OFFSET_MS
}

/**
 * Converts a YYYY-MM-DD calendar date in Europe/Moscow (UTC+3, no DST)
 * into inclusive end-of-day UTC epoch milliseconds (23:59:59.999+03:00) per INV-7.1/INV-7.2.
 */
export function mskDateEndInclusiveMs(dateYmd: string): number {
  return mskDateStartMs(dateYmd) + DAY_MS - 1
}

/** Zero-padded calendar parts of a UTC epoch ms timestamp in Europe/Moscow (UTC+3). */
function mskParts(epochMs: number) {
  const msk = new Date(epochMs + MSK_OFFSET_MS)
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    y: String(msk.getUTCFullYear()).padStart(4, '0'),
    m: pad(msk.getUTCMonth() + 1),
    d: pad(msk.getUTCDate()),
    hh: pad(msk.getUTCHours()),
    mm: pad(msk.getUTCMinutes()),
  }
}

/**
 * Formats a UTC epoch ms timestamp into YYYY-MM-DD in Europe/Moscow (UTC+3).
 */
export function formatMskDateYmd(epochMs: number): string {
  const { y, m, d } = mskParts(epochMs)
  return `${y}-${m}-${d}`
}

/**
 * Formats a YYYY-MM-DD date string into DD.MM.YYYY.
 */
export function formatMskDateYmdToRu(dateYmd: string): string {
  const match = DATE_ONLY_REGEX.exec(dateYmd)
  if (!match) return dateYmd
  return `${match[3]}.${match[2]}.${match[1]}`
}

/**
 * Formats a UTC epoch ms timestamp into DD.MM.YYYY in Europe/Moscow (UTC+3).
 */
export function formatMskDateRu(epochMs: number): string {
  const { y, m, d } = mskParts(epochMs)
  return `${d}.${m}.${y}`
}

/**
 * Formats a UTC epoch ms timestamp into "DD.MM.YYYY, HH:mm МСК".
 */
export function formatMskDateTimeRu(epochMs: number): string {
  const { y, m, d, hh, mm } = mskParts(epochMs)
  return `${d}.${m}.${y}, ${hh}:${mm} МСК`
}

/**
 * Computes RELATIVE_DAYS inclusive expiry (winDateMsk + relativeDays ending 23:59:59.999 MSK),
 * optionally capped by a hard redemption cutoff date (INV-7.2).
 */
export function computeRelativeMskExpiryMs(
  winEpochMs: number,
  relativeDays: number,
  hardCutoffDateYmd?: string | null
): number {
  if (!Number.isInteger(relativeDays) || relativeDays < 0) {
    throw new Error(`relativeDays must be a non-negative integer, got: ${relativeDays}`)
  }
  const winDateYmd = formatMskDateYmd(winEpochMs)
  const baseEnd = mskDateEndInclusiveMs(winDateYmd)
  const relativeEnd = baseEnd + relativeDays * DAY_MS
  if (hardCutoffDateYmd) {
    return Math.min(relativeEnd, mskDateEndInclusiveMs(hardCutoffDateYmd))
  }
  return relativeEnd
}

export interface CertificateValidity {
  validityMode: ValidityMode
  validityFixedDate?: string | null
  validityRelativeDays?: number | null
  redemptionHardCutoffDate?: string | null
}

/** Even an open-ended campaign stops issuing when its last valid certificate day ends. */
export function issuanceEndMs(endsAtMs: number | null, validity: CertificateValidity) {
  const cutoff =
    validity.validityMode === 'FIXED_DATE'
      ? validity.validityFixedDate
      : validity.redemptionHardCutoffDate
  if (!cutoff && validity.validityMode === 'RELATIVE_DAYS') return endsAtMs
  const ymd = parseRuOrIsoDateToYmd(cutoff)
  if (!ymd) return 0 // Fail closed for a legacy invalid or missing fixed date.
  return Math.min(endsAtMs ?? Infinity, mskDateEndInclusiveMs(ymd))
}

/** Computes authoritative entitlement expires_at_ms per INV-7.2. */
export function computeEntitlementExpiryMs(
  params: CertificateValidity & { winEpochMs?: number }
): number {
  const winEpochMs = params.winEpochMs ?? Date.now()
  if (params.validityMode === 'FIXED_DATE' && params.validityFixedDate) {
    return mskDateEndInclusiveMs(params.validityFixedDate)
  }
  const days = Math.max(0, Math.trunc(params.validityRelativeDays ?? 14))
  return computeRelativeMskExpiryMs(winEpochMs, days, params.redemptionHardCutoffDate)
}

/** Retention uses elapsed days. A gift issued at midnight must survive its final MSK day. */
export function minimumRetentionDays(validity: CertificateValidity, firstIssueMs: number) {
  const winEpochMs = mskDateStartMs(formatMskDateYmd(firstIssueMs))
  const expiry = computeEntitlementExpiryMs({ ...validity, winEpochMs })
  return Math.max(0, Math.ceil((expiry - winEpochMs) / DAY_MS))
}

const RU_MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
]

/** «31 декабря 2026» from YYYY-MM-DD: the one date format patient pages use. */
export function formatMskDateYmdLongRu(dateYmd: string): string {
  const match = DATE_ONLY_REGEX.exec(dateYmd)
  if (!match) return dateYmd
  return `${Number(match[3])} ${RU_MONTHS_GENITIVE[Number(match[2]) - 1]} ${match[1]}`
}

/** «31 декабря 2026» for an instant, read in Europe/Moscow. */
export function formatMskDateLongRu(epochMs: number): string {
  const [d, m, y] = formatMskDateRu(epochMs).split('.')
  return formatMskDateYmdLongRu(`${y}-${m}-${d}`)
}

/**
 * Builds a concise Russian countdown badge label relative to Europe/Moscow.
 */
export function formatCampaignCountdownMsk(
  endsAtMs: number | null | undefined,
  nowMs: number = Date.now()
): string {
  if (!endsAtMs) return 'Ограниченное время'
  const diffMs = endsAtMs - nowMs
  if (diffMs <= 0) return 'Завершается'
  const totalMinutes = Math.floor(diffMs / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours >= 24) {
    // «Акция до 5 марта»: says what ends, in words, so it is not read as the certificate date.
    const [day, month] = formatMskDateRu(endsAtMs).split('.')
    return `Акция до ${Number(day)} ${RU_MONTHS_GENITIVE[Number(month) - 1]}`
  }
  if (hours >= 1) {
    return `Осталось ${hours} ч ${minutes} мин`
  }
  return `Осталось ${Math.max(1, minutes)} мин`
}

/** «1 день», «3 дня», «21 день», «14 дней». */
export function formatDaysRu(days: number): string {
  const word = pluralRu(days, 'день', 'дня', 'дней')
  return `${days} ${word}`
}

/** How long a certificate is valid, as the patient reads it after «сертификат действует». */
export function formatValidityRu(params: CertificateValidity): string {
  // Patient wording: a date in words, «включительно» instead of a clock time and a time zone.
  if (params.validityMode === 'FIXED_DATE' && params.validityFixedDate) {
    return `до ${formatMskDateYmdLongRu(params.validityFixedDate)} включительно`
  }
  const days = formatDaysRu(params.validityRelativeDays ?? 14)
  if (params.redemptionHardCutoffDate) {
    return `${days}, но не позднее ${formatMskDateYmdLongRu(params.redemptionHardCutoffDate)}`
  }
  return `${days} с даты получения`
}
