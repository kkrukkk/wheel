import { createHmac } from 'node:crypto'
import type { H3Event } from 'h3'
import { getAppEnv, isPublicOriginSecure } from './env'

// A retry can overtake the initial response. Both must set the same credential.
function signRecovery(payload: string) {
  return createHmac('sha256', getAppEnv().BETTER_AUTH_SECRET)
    .update(`reme:recovery:${payload}`)
    .digest('base64url')
}

export function recoveryCredential(entitlementId: string, idempotencyKey: string) {
  return signRecovery(`v1:${entitlementId}:${idempotencyKey}`)
}

// A lost first draw response must not strand the reservation. The journey alone is never a credential.
export function pendingDrawToken(slug: string, revision: number, journey: string, nonce: string) {
  return signRecovery(`draw:v1:${slug}:${revision}:${journey}:${nonce}`)
}

// If the entire claim response is lost the browser still has the random HttpOnly hold.
export function heldRecoveryCredential(slug: string, hold: string) {
  return signRecovery(`held:v1:${slug}:${hold}`)
}

export function buildRecoveryCookieName(slug: string): string {
  return `reme_rec_${slug.replace(/[^a-z0-9_-]/gi, '').slice(0, 48)}`
}

export function buildRecoveryHintCookieName(slug: string): string {
  return `reme_rec_hint_${slug.replace(/[^a-z0-9_-]/gi, '').slice(0, 48)}`
}

export function setRecoveryCookies(event: H3Event, slug: string, maxAge: number, secret?: string) {
  const env = getAppEnv()
  const options = {
    httpOnly: true,
    secure: isPublicOriginSecure(env),
    sameSite: 'lax' as const,
    maxAge,
  }
  if (secret) {
    setCookie(event, buildRecoveryCookieName(slug), secret, {
      ...options,
      path: `/api/public/campaigns/${slug}`,
    })
  }
  // SSR can hide the wheel on reload without receiving the credential.
  setCookie(event, buildRecoveryHintCookieName(slug), '1', { ...options, path: `/c/${slug}` })
}
