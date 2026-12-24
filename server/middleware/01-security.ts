import {
  isLoopbackHostname,
  parseAllowedEmbedAncestors,
  resolveEffectivePublicOrigin,
  resolveHostSurface,
  safeHostname,
  safeOrigin,
  type HostSurface,
} from '../../shared/domain/hosts'
import { getAppEnv, type AppEnv } from '../utils/env'
import { getRequestId, throwApiError } from '../utils/errors'

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function buildAdminCsp(publicOrigin: string): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    `frame-src ${publicOrigin}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ].join('; ')
}

function buildPublicCsp(frameAncestors: string): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://mc.yandex.ru https://top-fwz1.mail.ru",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://mc.yandex.ru https://top-fwz1.mail.ru",
    "font-src 'self' data:",
    "connect-src 'self' https://mc.yandex.ru wss://mc.yandex.ru https://top-fwz1.mail.ru",
    `frame-ancestors ${frameAncestors}`,
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ].join('; ')
}

function isAdminRoutePath(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname.startsWith('/api/admin/') ||
    pathname === '/api/admin' ||
    pathname.startsWith('/api/auth/') ||
    pathname === '/api/auth' ||
    pathname === '/design-gallery' ||
    pathname.startsWith('/design-gallery/')
  )
}

function getAllowedOriginsForPath(params: {
  pathname: string
  surface: HostSurface
  hostHeader: string | undefined
  env: AppEnv
}): Set<string> {
  const { pathname, surface, hostHeader, env } = params
  const allowed = new Set<string>()
  const isStaffEndpoint = pathname.startsWith('/api/admin') || pathname.startsWith('/api/auth')

  if (isStaffEndpoint) {
    const adm = safeOrigin(env.ADMIN_APP_ORIGIN)
    if (adm) allowed.add(adm)
  } else {
    const pub = safeOrigin(env.PUBLIC_APP_ORIGIN)
    if (pub) allowed.add(pub)
  }

  // In non-production, allow matching loopback host for the active surface
  if (env.NODE_ENV !== 'production' && hostHeader) {
    const hostOnly = safeHostname(`http://${hostHeader}`)
    if (isLoopbackHostname(hostOnly)) {
      const canAllowCurrentHost =
        surface === 'combined' ||
        (isStaffEndpoint && surface === 'admin') ||
        (!isStaffEndpoint && surface === 'public')
      if (canAllowCurrentHost) {
        allowed.add(`http://${hostHeader}`)
        allowed.add(`https://${hostHeader}`)
      }
    }
  }

  return allowed
}

export default defineEventHandler((event) => {
  const requestId = getRequestId(event)
  setResponseHeader(event, 'X-Request-Id', requestId)

  const rawPath = event.path || '/'
  const qIndex = rawPath.indexOf('?')
  const requestPathname = qIndex !== -1 ? rawPath.slice(0, qIndex) : rawPath
  const pathname = requestPathname.toLowerCase()
  const search = qIndex !== -1 ? rawPath.slice(qIndex) : ''
  const hostHeader = getRequestHeader(event, 'host')
  const env = getAppEnv()

  const surface = resolveHostSurface({
    hostHeader,
    publicOrigin: env.PUBLIC_APP_ORIGIN,
    adminOrigin: env.ADMIN_APP_ORIGIN,
    nodeEnv: env.NODE_ENV,
  })
  event.context.hostSurface = surface

  const publicOrigin = resolveEffectivePublicOrigin({
    publicOrigin: env.PUBLIC_APP_ORIGIN,
    hostHeader,
    nodeEnv: env.NODE_ENV,
  })

  const isGuestPage = pathname.startsWith('/c/') || pathname === '/spasibo'

  // Staff SSR can include names, contacts and consent proofs. Campaign SSR depends on the
  // recovery hint cookie. Neither response belongs in a browser or intermediary cache.
  if (isAdminRoutePath(pathname) || isGuestPage) {
    setResponseHeader(event, 'Cache-Control', 'private, no-store')
  }
  if (surface === 'public' && isAdminRoutePath(pathname)) {
    setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
    if (pathname.startsWith('/api/')) {
      throwApiError(event, {
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Ресурс не найден.',
      })
    }
    throw createError({
      statusCode: 404,
      statusMessage: 'Not Found',
      message: 'Страница не найдена',
    })
  }

  if (surface === 'admin') {
    setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')

    // Staff root entry point -> direct entry into /admin workspace
    if (pathname === '/') {
      return sendRedirect(event, '/admin', 302)
    }

    // Guest pages opened on the admin host redirect cleanly to the public one
    if (isGuestPage) {
      return sendRedirect(event, `${publicOrigin}${requestPathname}${search}`, 302)
    }

    // Public participation APIs do not run on the isolated admin host (except read-only campaign preview if ever needed; block mutating public spins)
    if (pathname.startsWith('/api/public/') && MUTATING_METHODS.has(event.method.toUpperCase())) {
      throwApiError(event, {
        statusCode: 404,
        code: 'NOT_FOUND',
        message: 'Ресурс не найден.',
      })
    }
  }

  if (pathname.startsWith('/admin')) {
    setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  }

  // 2. Determine whether this specific request is an allowed campaign embed (/c/:slug?embed=1)
  // Nuxt renders an error page through an internal `/__nuxt_error?url=<opened page>` request whose
  // headers replace those of the original response. Framing follows the page the visitor opened,
  // so a missing campaign inside the Tilda block shows its notice instead of a browser refusal.
  const query = getQuery(event)
  const openedUrl =
    pathname === '/__nuxt_error' && typeof query.url === 'string'
      ? URL.parse(query.url, 'http://error.invalid')
      : null
  const isEmbedCampaignView =
    surface !== 'admin' &&
    (openedUrl
      ? /^\/c\/[^/]+\/?$/.test(openedUrl.pathname.toLowerCase()) &&
        openedUrl.searchParams.get('embed') === '1'
      : /^\/c\/[^/]+\/?$/.test(pathname) && query.embed === '1')
  const frameAncestors = isEmbedCampaignView
    ? parseAllowedEmbedAncestors(env.TILDA_ALLOWED_ORIGINS)
    : "'none'"

  // 3. Global security headers
  setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
  setResponseHeader(event, 'Referrer-Policy', 'strict-origin-when-cross-origin')
  if (frameAncestors === "'none'") {
    setResponseHeader(event, 'X-Frame-Options', 'DENY')
  } else if (!openedUrl) {
    // An embed that ends in an error page (a missing campaign) gets Nitro's default error headers
    // after this middleware, including `X-Frame-Options: DENY`. The allowlist in frame-ancestors
    // governs framing here, so that one header is not applied to this response.
    const res = event.node.res
    const setHeader = res.setHeader.bind(res)
    res.setHeader = (name, value) =>
      name.toLowerCase() === 'x-frame-options' ? res : setHeader(name, value)
  }
  setResponseHeader(event, 'Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  if (
    env.NODE_ENV === 'production' &&
    (env.PUBLIC_APP_ORIGIN.startsWith('https://') || env.ADMIN_APP_ORIGIN.startsWith('https://'))
  ) {
    setResponseHeader(event, 'Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }

  // 4. Split CSP headers (admin strictly zero third-party; public allows consent-gated pixels; embed scopes frame-ancestors)
  if (
    !pathname.startsWith('/api/') &&
    !pathname.startsWith('/_nuxt/') &&
    !pathname.startsWith('/uploads/')
  ) {
    if (pathname.startsWith('/admin') || surface === 'admin') {
      setResponseHeader(event, 'Content-Security-Policy', buildAdminCsp(publicOrigin))
    } else {
      setResponseHeader(event, 'Content-Security-Policy', buildPublicCsp(frameAncestors))
    }
  }

  // 5. Strict Origin/CSRF check on all mutating /api/* requests (A14)
  if (pathname.startsWith('/api/') && MUTATING_METHODS.has(event.method.toUpperCase())) {
    const originHeader = getRequestHeader(event, 'origin')
    const allowedOrigins = getAllowedOriginsForPath({
      pathname,
      surface,
      hostHeader,
      env,
    })

    if (!originHeader || !allowedOrigins.has(originHeader)) {
      throwApiError(event, {
        statusCode: 403,
        code: originHeader ? 'CSRF_ORIGIN_MISMATCH' : 'CSRF_MISSING_ORIGIN',
        message: 'Не удалось подтвердить источник запроса. Обновите страницу.',
      })
    }
  }
})
