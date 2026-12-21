export type HostSurface = 'public' | 'admin' | 'combined'

function normalizeHostname(rawHost: string | undefined | null): string {
  if (!rawHost) return ''
  const trimmed = rawHost.trim().toLowerCase().replace(/\.$/, '')
  if (!trimmed) return ''
  // IPv6 literal [::1]:3000
  if (trimmed.startsWith('[')) {
    const end = trimmed.indexOf(']')
    return end !== -1 ? trimmed.slice(0, end + 1) : trimmed
  }
  const colonIdx = trimmed.indexOf(':')
  return colonIdx !== -1 ? trimmed.slice(0, colonIdx) : trimmed
}

function extractPort(rawHost: string | undefined | null): string {
  if (!rawHost) return ''
  const trimmed = rawHost.trim()
  if (trimmed.startsWith('[')) {
    const after = trimmed.slice(trimmed.indexOf(']') + 1)
    return after.startsWith(':') ? after.slice(1) : ''
  }
  const idx = trimmed.lastIndexOf(':')
  return idx !== -1 ? trimmed.slice(idx + 1) : ''
}

export function safeOrigin(urlLike: string | undefined | null, fallback = ''): string {
  if (!urlLike) return fallback
  try {
    const url = new URL(urlLike.trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : fallback
  } catch {
    return fallback
  }
}

export function safeHostname(urlLike: string | undefined | null): string {
  if (!urlLike) return ''
  try {
    return new URL(urlLike.trim()).hostname.toLowerCase().replace(/\.$/, '')
  } catch {
    return ''
  }
}

export function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.endsWith('.localhost')
  )
}

export function resolveHostSurface(params: {
  hostHeader: string | undefined
  publicOrigin: string
  adminOrigin: string
  nodeEnv: 'development' | 'test' | 'production'
}): HostSurface {
  const incomingHostname = normalizeHostname(params.hostHeader)
  const publicHostname = safeHostname(params.publicOrigin)
  const adminHostname = safeHostname(params.adminOrigin)

  // Explicit multi-host configuration (e.g. wheel.reme-clinic.ru vs admin-wheel.reme-clinic.ru)
  if (publicHostname && adminHostname && publicHostname !== adminHostname) {
    if (incomingHostname && incomingHostname === adminHostname) {
      return 'admin'
    }
    if (incomingHostname && incomingHostname === publicHostname) {
      return 'public'
    }
    // Fail-closed: never expose admin workspace or auth endpoints on an unknown host
    return 'public'
  }

  // Local multi-host convenience on *.localhost even when env uses single-origin defaults
  if (params.nodeEnv !== 'production' && incomingHostname.endsWith('.localhost')) {
    if (incomingHostname.startsWith('admin-wheel.') || incomingHostname.startsWith('admin.')) {
      return 'admin'
    }
    if (incomingHostname.startsWith('wheel.')) {
      return 'public'
    }
  }

  // Single-origin fallback (e.g. local http://localhost:3000 or production single-domain fallback)
  return 'combined'
}

export function resolveEffectivePublicOrigin(params: {
  publicOrigin: string
  hostHeader?: string
  nodeEnv: 'development' | 'test' | 'production'
}): string {
  const configured = safeOrigin(params.publicOrigin, 'http://localhost:3000')
  if (params.nodeEnv !== 'production' && params.hostHeader) {
    const incomingHostname = normalizeHostname(params.hostHeader)
    const port = extractPort(params.hostHeader)
    const portSuffix = port ? `:${port}` : ''
    if (incomingHostname === 'admin-wheel.localhost' || incomingHostname === 'wheel.localhost') {
      return `http://wheel.localhost${portSuffix}`
    }
  }
  return configured
}

export function resolveEffectiveAdminOrigin(params: {
  adminOrigin: string
  hostHeader?: string
  nodeEnv: 'development' | 'test' | 'production'
}): string {
  const configured = safeOrigin(params.adminOrigin, 'http://localhost:3000')
  if (params.nodeEnv !== 'production' && params.hostHeader) {
    const incomingHostname = normalizeHostname(params.hostHeader)
    const port = extractPort(params.hostHeader)
    const portSuffix = port ? `:${port}` : ''
    if (incomingHostname === 'admin-wheel.localhost' || incomingHostname === 'wheel.localhost') {
      return `http://admin-wheel.localhost${portSuffix}`
    }
  }
  return configured
}

export function parseAllowedEmbedAncestors(rawOrigins: string): string {
  const origins = rawOrigins
    .split(/[\s,;]+/)
    .map((value) => value.replace(/\/$/, ''))
    .filter((value) => /^https?:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::\d{1,5})?$/i.test(value))
    .map((value) => safeOrigin(value))
    .filter(Boolean)
  return [...new Set(origins)].join(' ') || "'none'"
}
