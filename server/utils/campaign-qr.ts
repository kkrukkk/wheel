import { campaignTag } from '../../shared/domain/attribution'
import QRCode from 'qrcode'
import { resolveEffectivePublicOrigin } from '../../shared/domain/hosts'
import { getSqlite } from '../db/client'
import { getAppEnv } from './env'
import { throwApiError } from './errors'
import { requireStaff } from './staff-guard'

export function campaignQr(type: 'svg' | 'png') {
  return defineEventHandler(async (event) => {
    await requireStaff(event, { roles: ['admin_marketer'] })
    const id = getRouterParam(event, 'id')
    const query = getQuery(event)
    const utmSource = typeof query.utm_source === 'string' ? query.utm_source.trim() : ''
    if (utmSource && (utmSource.length > 64 || !campaignTag.test(utmSource)))
      throwApiError(event, {
        statusCode: 400,
        code: 'INVALID_SOURCE',
        message: 'Укажите метку без контактных данных.',
      })

    const row = getSqlite().prepare('SELECT slug FROM campaigns WHERE id = ?').get(id) as
      { slug: string } | undefined

    if (!row) {
      throwApiError(event, {
        statusCode: 404,
        code: 'CAMPAIGN_NOT_FOUND',
        message: 'Акция не найдена.',
      })
    }

    const env = getAppEnv()
    const base = resolveEffectivePublicOrigin({
      publicOrigin: env.PUBLIC_APP_ORIGIN,
      hostHeader: getRequestHeader(event, 'host'),
      nodeEnv: env.NODE_ENV,
    }).replace(/\/$/, '')
    const url = utmSource
      ? `${base}/c/${row.slug}?utm_source=${encodeURIComponent(utmSource)}`
      : `${base}/c/${row.slug}`

    const options = {
      errorCorrectionLevel: 'M',
      // The quiet zone of the standard: printed codes stand on photos and coloured cards.
      margin: 4,
      width: type === 'png' ? 1024 : 512,
      color: { dark: '#18181B', light: '#FFFFFF' },
    } as const
    setResponseHeader(
      event,
      'Content-Type',
      type === 'svg' ? 'image/svg+xml; charset=utf-8' : 'image/png'
    )
    setResponseHeader(
      event,
      'Content-Disposition',
      `attachment; filename="reme-wheel-${row.slug}.${type}"`
    )
    return type === 'png'
      ? QRCode.toBuffer(url, { ...options, type })
      : QRCode.toString(url, { ...options, type })
  })
}
