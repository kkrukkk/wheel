import { parsePhoneNumberFromString } from 'libphonenumber-js/min'

/**
 * Normalizes typed, pasted, or iOS QuickType-autofilled Russian & international phone inputs
 * into canonical E.164 (+7XXXXXXXXXX for RU) without truncating digits (INV-4.1, AT-06).
 */
export function normalizePhoneToE164(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null

  // Extract digits while preserving explicit leading '+'
  const hasPlus = trimmed.startsWith('+')
  const digits = trimmed.replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 15) return null

  // An explicit +8… is international. Never reinterpret it as a domestic trunk prefix.
  if (hasPlus && !digits.startsWith('7')) {
    const candidate = `+${digits}`
    const parsed = parsePhoneNumberFromString(candidate)
    return parsed?.isValid() && parsed.number === candidate ? parsed.number : null
  }

  // Fast, lossless handling for common Russian formats:
  // 10 digits (9000000099), 11 digits starting with 8 or 7 (89000000099, 79000000099, +79000000099)
  if (!hasPlus && digits.length === 10 && /^[3489]/.test(digits)) {
    const candidate = `+7${digits}`
    const parsed = parsePhoneNumberFromString(candidate, 'RU')
    return parsed?.isValid() ? parsed.number : candidate
  }

  if (digits.length === 11 && (digits.startsWith('8') || digits.startsWith('7'))) {
    const candidate = `+7${digits.slice(1)}`
    const parsed = parsePhoneNumberFromString(candidate, 'RU')
    if (parsed?.isValid()) return parsed.number
    // Allow valid synthetic/test RU 9xx numbers (e.g. +79000000099) used in AT-06
    if (/^\+7[3489]\d{9}$/.test(candidate)) return candidate
    return null
  }

  return null
}

/**
 * Formats canonical E.164 (or raw phone) into readable Russian or international notation.
 */
export function formatPhoneDisplay(rawOrE164: string | null | undefined): string {
  if (!rawOrE164) return '—'
  const e164 = normalizePhoneToE164(rawOrE164)
  if (!e164) return rawOrE164

  if (e164.startsWith('+7') && e164.length === 12) {
    const body = e164.slice(2)
    return `+7 (${body.slice(0, 3)}) ${body.slice(3, 6)}-${body.slice(6, 8)}-${body.slice(8, 10)}`
  }

  const parsed = parsePhoneNumberFromString(e164)
  return parsed ? parsed.formatInternational() : e164
}

/**
 * Paste-safe interactive phone formatter for <input type="tel">.
 * Reject the entire edit on overflow. Clipping a paste can turn a typo into another guest’s number.
 */
export function formatPhoneInputLive(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return ''

  const hasPlus = trimmed.startsWith('+')
  const digits = trimmed.replace(/\D/g, '')
  if (!digits) return hasPlus ? '+' : ''

  // Non-RU international number starting with + and country code other than 7
  if (hasPlus && !digits.startsWith('7')) {
    return digits.length <= 15 ? `+${digits}` : null
  }

  let body = digits
  if (hasPlus && body.startsWith('7')) {
    // An 8 or 7 after the country code can belong to the number. Never guess which digit is extra.
    body = body.slice(1)
  } else if (!hasPlus && (body.startsWith('8') || body.startsWith('7'))) {
    // Strip RU trunk/country prefix on 11+ digits (pasted 89xx.../79xx...) or single leading digit typed first.
    // Preserve bare 10-digit numbers starting with 8 (e.g. 8121234567) which normalizePhoneToE164 accepts as +7812...
    if (body.length !== 10 || body.startsWith('7')) {
      body = body.slice(1)
    }
  }
  if (body.length > 10) return null
  let out = '+7'
  if (body.length > 0) out += ` (${body.slice(0, 3)}`
  // Close ')' only once the 4th digit arrives so single-tap Backspace is never trapped on ')'.
  if (body.length > 3) out += `) ${body.slice(3, 6)}`
  if (body.length > 6) out += `-${body.slice(6, 8)}`
  if (body.length > 8) out += `-${body.slice(8)}`
  return out
}

/**
 * Extracts normalized search digits for reception lookup (maps 11-digit 8... to 7...).
 */
export function extractLookupPhoneDigits(raw: string): string {
  // A mistyped certificate code must never open an unrelated contact by its embedded digits.
  if (!/^\+?[\d\s().\-–—]+$/.test(raw.trim())) return ''
  const digits = raw.replace(/\D/g, '')
  if (!raw.trimStart().startsWith('+') && digits.length === 11 && digits.startsWith('8')) {
    return `7${digits.slice(1)}`
  }
  return digits
}
