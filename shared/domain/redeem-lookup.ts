import { extractLookupPhoneDigits } from './phone'

/** Fewest characters of a code (after REME-) or digits of a phone that a partial search accepts. */
const LOOKUP_MIN_PARTIAL = 4

/**
 * Reads what reception typed at the desk: a code, possibly dictated with spaces or without the
 * hyphen ("reme 7zj72est"), or the last digits of a phone. A partial query must carry at least
 * LOOKUP_MIN_PARTIAL meaningful characters, and phone digits match the end of the number only,
 * so a short or generic query («E», «REME-», «9000») never lists the clinic's whole base.
 */
export function parseRedeemQuery(raw: string): {
  code: string
  codeCore: string
  phoneSuffix: string
} {
  const compact = raw.toUpperCase().replace(/\s+/g, '')
  const code = /^REME[^-]/.test(compact) ? `REME-${compact.slice(4)}` : compact
  const codeCore = code.replace(/^REME-?/, '')
  const digits = extractLookupPhoneDigits(raw)
  const phoneSuffix = digits.length === 11 && digits.startsWith('7') ? digits.slice(1) : digits
  return {
    code,
    codeCore: codeCore.length >= LOOKUP_MIN_PARTIAL ? codeCore : '',
    phoneSuffix: phoneSuffix.length >= LOOKUP_MIN_PARTIAL ? phoneSuffix : '',
  }
}
