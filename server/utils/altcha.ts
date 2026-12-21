import { createChallenge, verifySolution } from 'altcha-lib/v1'
import { getAppEnv } from './env'

const usedSalts = new Map<string, number>()
const CHALLENGE_TTL_MS = 5 * 60 * 1000

function getHmacKey(): string {
  const env = getAppEnv()
  return env.ALTCHA_HMAC_KEY || env.BETTER_AUTH_SECRET
}

export async function createAltchaChallenge() {
  const expires = new Date(Date.now() + CHALLENGE_TTL_MS)
  return createChallenge({
    hmacKey: getHmacKey(),
    maxNumber: 50_000,
    expires,
  })
}

export async function verifyAltchaPayload(payload: string): Promise<boolean> {
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64').toString('utf8')) as {
      salt?: string
    }
    const salt = decoded?.salt
    if (!salt || typeof salt !== 'string') return false

    const now = Date.now()
    for (const [k, exp] of usedSalts.entries()) {
      if (exp <= now) usedSalts.delete(k)
    }
    if (usedSalts.has(salt)) return false

    const ok = await verifySolution(payload, getHmacKey(), true)
    // Another request may have finished verifying the same proof while we awaited it.
    if (!ok || usedSalts.has(salt)) return false
    usedSalts.set(salt, now + CHALLENGE_TTL_MS)
    return true
  } catch {
    return false
  }
}
