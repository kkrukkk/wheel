import { createHash, randomBytes, randomInt } from 'node:crypto'
import {
  MIN_AUTO_CODE_RANDOM_LENGTH,
  UNAMBIGUOUS_CODE_ALPHABET,
} from '../../shared/constants/domain'

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function generateOpaqueToken(byteLength = 24): string {
  return randomBytes(byteLength).toString('base64url')
}

/**
 * Generates an unambiguous random code (>=8 chars from 32-char alphabet, excluding 0/O/1/I/l)
 * using Node CSPRNG crypto.randomInt (INV-3.2, A11). Hard-rejects TEST* prefixes (INV-10.3).
 */
export function generateUnambiguousCode(prefix: string): string {
  const cleanPrefix = prefix.trim().toUpperCase() || 'REME-'
  if (cleanPrefix.replace(/\s/g, '').startsWith('TEST')) {
    throw new Error('TEST- prefix is strictly reserved for Zero-DB test spins (INV-10.3)')
  }
  // A short prefix (e.g. TES) can become a reserved code at the suffix boundary.
  let code: string
  do {
    code = cleanPrefix
    for (let i = 0; i < MIN_AUTO_CODE_RANDOM_LENGTH; i++) {
      code += UNAMBIGUOUS_CODE_ALPHABET[randomInt(0, UNAMBIGUOUS_CODE_ALPHABET.length)]
    }
  } while (code.replace(/\s/g, '').startsWith('TEST'))
  return code
}

/**
 * Generates a cryptographically secure landing offset ratio in [0.20, 0.80],
 * well inside the INV-1.3 band [0.12, 0.88] of the winning sector.
 */
export function generateSafeLandingRatio(): number {
  return randomInt(200, 801) / 1000
}
