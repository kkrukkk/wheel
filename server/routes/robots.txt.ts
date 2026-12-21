import { resolveHostSurface } from '~~/shared/domain/hosts'
import { getAppEnv } from '../utils/env'

/**
 * Only campaign pages on the public host are meant for search engines. The staff host is closed
 * entirely; on a shared host the workspace and the API stay out of the index.
 */
export default defineEventHandler((event) => {
  // HEAD too: uptime checks and some crawlers probe robots.txt without a body.
  assertMethod(event, ['GET', 'HEAD'])
  const env = getAppEnv()
  const surface = resolveHostSurface({
    hostHeader: getRequestHeader(event, 'host'),
    publicOrigin: env.PUBLIC_APP_ORIGIN,
    adminOrigin: env.ADMIN_APP_ORIGIN,
    nodeEnv: env.NODE_ENV,
  })

  const rules =
    surface === 'admin'
      ? ['User-agent: *', 'Disallow: /']
      : [
          'User-agent: *',
          // Link previews (Telegram, VK) fetch the share image from the API.
          'Allow: /api/public/campaigns/*/og.png',
          'Allow: /api/public/campaigns/*/og.jpg',
          'Disallow: /admin',
          'Disallow: /api/',
        ]

  setResponseHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  setResponseHeader(event, 'Cache-Control', 'public, max-age=3600')
  return `${rules.join('\n')}\n`
})
