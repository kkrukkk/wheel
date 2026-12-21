import type { H3Event } from 'h3'

const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/**
 * Extracts client IP safely, trusting X-Forwarded-For / X-Real-IP strictly
 * when the direct peer connection comes from local reverse proxy loopback (Caddy).
 */
export function getClientIp(event: H3Event): string {
  const remoteAddr = event.node.req.socket?.remoteAddress || ''
  // Trust forwarded headers from local reverse proxy loopback OR in-process Nitro SSR localFetch (no TCP socket).
  if (!remoteAddr || LOOPBACK_ADDRS.has(remoteAddr)) {
    const xff = getRequestHeader(event, 'x-forwarded-for')
    if (xff) {
      // Use the rightmost entry appended by our trusted loopback reverse proxy (Caddy)
      const parts = xff
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const rightmost = parts[parts.length - 1]
      if (rightmost) return rightmost
    }
    const realIp = getRequestHeader(event, 'x-real-ip')?.trim()
    if (realIp) return realIp
    if (!remoteAddr) return '127.0.0.1'
  }
  return remoteAddr
}

export function isLoopbackIp(ip: string): boolean {
  return LOOPBACK_ADDRS.has(ip.trim())
}
