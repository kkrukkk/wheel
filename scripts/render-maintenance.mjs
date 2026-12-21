import { readFileSync } from 'node:fs'
import './application-imports.mjs'

const { getAppEnv } = await import('../server/utils/env.ts')
const { clinicPhone } = await import('../shared/constants/clinic.ts')
const env = getAppEnv()
const phone = clinicPhone(env.NUXT_PUBLIC_CLINIC_PHONE)
const booking = new URL(env.NUXT_PUBLIC_SQNS_BOOKING_URL)
const template = readFileSync(
  new URL('../infra/caddy/maintenance/index.html', import.meta.url),
  'utf8'
)
process.stdout.write(
  template
    .replace('{{phoneHref}}', phone.href)
    .replace('{{phone}}', phone.display)
    .replace('{{bookingUrl}}', () =>
      booking.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    )
)
