import { createHmac, randomInt } from 'node:crypto'
import type { H3Event } from 'h3'
import type { AppearanceConfig } from '../../shared/schemas/campaign'
import { sha256Hex } from './crypto'
import { getAppEnv, isPublicOriginSecure } from './env'

export type LayoutVariant = AppearanceConfig['pageLayout']

// Exactly two possible values per campaign. Neither identifies a person nor authorizes a draw.
export function layoutVariant(
  event: H3Event,
  slug: string,
  assign = false
): LayoutVariant | undefined {
  const name = 'reme_layout_' + sha256Hex(slug).slice(0, 20)
  const stored = getCookie(event, name)
  if (!stored && !assign) return
  const env = getAppEnv()
  const stamp = (mode: LayoutVariant) =>
    createHmac('sha256', env.BETTER_AUTH_SECRET)
      .update('layout:' + slug + ':' + mode)
      .digest('base64url')
  if (stored === stamp('form_first')) return 'form_first'
  if (stored === stamp('spin_first')) return 'spin_first'
  if (!assign) return
  const mode = randomInt(2) ? 'spin_first' : 'form_first'
  setCookie(event, name, stamp(mode), {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: isPublicOriginSecure(env),
  })
  return mode
}
