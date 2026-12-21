import { DEMO_CLINIC_PHONE, DEMO_SQNS_URL } from '../../shared/constants/clinic'
import { isSqnsUrl } from '../../shared/domain/sqns'
import { isLoopbackHostname, safeHostname } from '../../shared/domain/hosts'
import { z } from 'zod'

const originSchema = z.url().transform((value, ctx) => {
  const url = new URL(value)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    ctx.addIssue({ code: 'custom', message: 'Expected an HTTP(S) origin without a path' })
    return z.NEVER
  }
  return url.origin
})

const optionalOrigin = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim() || undefined : value),
  originSchema.optional()
)

const rawEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_ORIGIN: originSchema.default('http://localhost:3000'),
  PUBLIC_APP_ORIGIN: optionalOrigin,
  NUXT_PUBLIC_CLINIC_PHONE: z
    .string()
    .regex(/^\+7(?: ?\d){10}$/)
    .default(DEMO_CLINIC_PHONE),
  NUXT_PUBLIC_SQNS_BOOKING_URL: z.string().max(500).refine(isSqnsUrl).default(DEMO_SQNS_URL),
  ADMIN_APP_ORIGIN: optionalOrigin,
  DATABASE_PATH: z.string().min(1).default('./data/wheel.db'),
  UPLOADS_DIR: z.string().min(1).default('./data/uploads'),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, 'BETTER_AUTH_SECRET must be at least 32 characters')
    .default('dev-only-insecure-secret-change-me-32-chars-minimum'),
  BETTER_AUTH_URL: optionalOrigin,
  TILDA_ALLOWED_ORIGINS: z.string().default('https://reme-clinic.ru https://www.reme-clinic.ru'),
  SPIN_RATE_LIMIT_PER_HOUR_PER_IP: z.coerce.number().int().min(1).max(1000).default(45),
  SPIN_RATE_LIMIT_PER_30S_PER_IP: z.coerce.number().int().min(1).max(1000).default(5),
  ALTCHA_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  ALTCHA_HMAC_KEY: z.string().default(''),
  GIFT_TELEGRAM_NAME: z.string().trim().default(''),
  GIFT_TELEGRAM_TOKEN: z.string().trim().default(''),
  GIFT_TELEGRAM_SECRET: z.string().trim().default(''),
  GIFT_MAX_NAME: z.string().trim().default(''),
  GIFT_MAX_TOKEN: z.string().trim().default(''),
  GIFT_MAX_SECRET: z.string().trim().default(''),
  TELEGRAM_BOT_TOKEN: z.string().default(''),
  TELEGRAM_API_BASE_URL: z.string().url().default('https://api.telegram.org'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
})

export type AppEnv = Omit<
  z.output<typeof rawEnvSchema>,
  'PUBLIC_APP_ORIGIN' | 'ADMIN_APP_ORIGIN' | 'BETTER_AUTH_URL'
> & {
  PUBLIC_APP_ORIGIN: string
  ADMIN_APP_ORIGIN: string
  BETTER_AUTH_URL: string
}

let cachedEnv: AppEnv | null = null

/** Browsers only return Secure cookies over HTTPS, so the public origin decides the flag. */
export function isPublicOriginSecure(
  env: Pick<AppEnv, 'PUBLIC_APP_ORIGIN'> = getAppEnv()
): boolean {
  return env.PUBLIC_APP_ORIGIN.startsWith('https://')
}

export function getAppEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  if (source === process.env && cachedEnv) {
    return cachedEnv
  }
  const parsed = rawEnvSchema.parse(source)
  if (
    parsed.NODE_ENV === 'production' &&
    (parsed.BETTER_AUTH_SECRET.startsWith('dev-only-insecure-secret') ||
      parsed.BETTER_AUTH_SECRET.startsWith('replace-with-'))
  ) {
    throw new Error('Refusing to start in production with default BETTER_AUTH_SECRET')
  }

  const publicOrigin = parsed.PUBLIC_APP_ORIGIN || parsed.APP_ORIGIN
  const adminOrigin = parsed.ADMIN_APP_ORIGIN || parsed.BETTER_AUTH_URL || parsed.APP_ORIGIN
  if (parsed.BETTER_AUTH_URL && parsed.BETTER_AUTH_URL !== adminOrigin) {
    throw new Error('BETTER_AUTH_URL must match ADMIN_APP_ORIGIN')
  }

  if (parsed.NODE_ENV === 'production') {
    if (
      parsed.ALTCHA_ENABLED &&
      (parsed.ALTCHA_HMAC_KEY.length < 32 || parsed.ALTCHA_HMAC_KEY.startsWith('replace-with-'))
    ) {
      throw new Error('Production with ALTCHA_ENABLED=true requires a random ALTCHA_HMAC_KEY')
    }
    if (!parsed.PUBLIC_APP_ORIGIN || !parsed.ADMIN_APP_ORIGIN)
      throw new Error('Production requires explicit PUBLIC_APP_ORIGIN and ADMIN_APP_ORIGIN')
    const hosts = [publicOrigin, adminOrigin].map((origin) => safeHostname(origin))
    const localFixture =
      source.E2E_FIXTURES === '1' &&
      (source.NITRO_HOST || source.HOST) === '127.0.0.1' &&
      !source.NITRO_UNIX_SOCKET &&
      hosts.every(isLoopbackHostname)
    if (source.E2E_FIXTURES === '1' && !localFixture)
      throw new Error('E2E fixtures require local origins and a loopback listener')
    if (
      !localFixture &&
      (hosts[0] === hosts[1] ||
        hosts.some(isLoopbackHostname) ||
        !publicOrigin.startsWith('https://') ||
        !adminOrigin.startsWith('https://'))
    ) {
      throw new Error('Production requires separate HTTPS hosts for public and admin origins')
    }
    if (
      source.NUXT_PUBLIC_APP_ORIGIN !== publicOrigin ||
      source.NUXT_PUBLIC_ADMIN_ORIGIN !== adminOrigin
    ) {
      throw new Error('Nuxt public origins must match the configured public and admin origins')
    }
    if (
      !localFixture &&
      (parsed.NUXT_PUBLIC_CLINIC_PHONE.replaceAll(' ', '') ===
        DEMO_CLINIC_PHONE.replaceAll(' ', '') ||
        parsed.NUXT_PUBLIC_SQNS_BOOKING_URL === DEMO_SQNS_URL)
    ) {
      throw new Error(
        'Configure NUXT_PUBLIC_CLINIC_PHONE and NUXT_PUBLIC_SQNS_BOOKING_URL for production'
      )
    }
  }

  const resolved: AppEnv = {
    ...parsed,
    APP_ORIGIN: publicOrigin,
    PUBLIC_APP_ORIGIN: publicOrigin,
    ADMIN_APP_ORIGIN: adminOrigin,
    BETTER_AUTH_URL: adminOrigin,
  }

  if (source === process.env) {
    cachedEnv = resolved
  }
  return resolved
}
