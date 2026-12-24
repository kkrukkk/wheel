// Fills a running development server with believable synthetic activity through the real API:
// page opens, spins, booking clicks, redemptions at the desk, one voided certificate and the
// marketer's follow-up stages. Use only synthetic accounts and a disposable database.
//
//   pnpm db:seed -- --reset && pnpm dev     (fresh campaigns, server on :3000)
//   pnpm db:demo                             (or DEMO_BASE_URL=http://localhost:3210 pnpm db:demo)
//
// The server must run the seeded campaigns. Spins go through the per-IP limit
// (SPIN_RATE_LIMIT_PER_HOUR_PER_IP, 45 by default), so run it once per hour at most.
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { developmentSettings } from './development.mjs'

const { isLoopbackHostname } = await import('../shared/domain/hosts.ts')
const { dbPath, admin, reception } = developmentSettings()
const target = new URL(process.env.DEMO_BASE_URL || 'http://localhost:3000')
if (
  process.env.NODE_ENV !== 'development' ||
  !isLoopbackHostname(target.hostname) ||
  !['http:', 'https:'].includes(target.protocol) ||
  target.username ||
  target.password ||
  target.pathname !== '/' ||
  target.search ||
  target.hash
) {
  throw new Error('Demo activity requires a local development origin.')
}
const BASE = target.origin

const USER_AGENTS = {
  mobile:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  tablet:
    'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  desktop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36',
}

// A small deterministic generator, so two runs on fresh databases look the same.
let state = 20261210
function rand() {
  state = (state * 1103515245 + 12345) % 2 ** 31
  return state / 2 ** 31
}
const pick = (items) => items[Math.floor(rand() * items.length)]
const weighted = (pairs) => {
  const total = pairs.reduce((sum, [, w]) => sum + w, 0)
  let roll = rand() * total
  for (const [value, w] of pairs) {
    roll -= w
    if (roll <= 0) return value
  }
  return pairs[pairs.length - 1][0]
}

const PATIENTS = Array.from({ length: 21 }, (_, i) => [
  'Демо Гость ' + (i + 1),
  i % 3 === 0 ? '@demo_guest_' + (i + 1) : '',
])

const CHANNELS = {
  'bellarti-winter': [
    ['tilda_banner', 5],
    ['direct', 3],
    ['telegram', 3],
    ['vk_post', 2],
    ['yandex_direct', 2],
    ['friend', 1],
  ],
  'first-visit': [
    ['qr_clinic', 6],
    ['direct', 2],
    ['telegram', 1],
  ],
  'evening-glow': [
    ['telegram', 3],
    ['direct', 1],
  ],
  'new-year-evening': [
    ['telegram', 4],
    ['qr_clinic', 3],
    ['friend', 2],
    ['direct', 1],
  ],
  'gift-finder': [
    ['telegram', 4],
    ['vk_post', 3],
    ['yandex_direct', 2],
    ['direct', 2],
  ],
  'morpheus-autumn': [
    ['tilda_banner', 3],
    ['vk_post', 2],
    ['direct', 2],
  ],
}

const deviceFor = () =>
  weighted([
    ['mobile', 8],
    ['desktop', 2],
    ['tablet', 1],
  ])

async function request(path, { method = 'GET', body, cookie, device = 'desktop' } = {}) {
  const send = () =>
    fetch(`${BASE}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        origin: BASE,
        'user-agent': USER_AGENTS[device],
        ...(cookie ? { cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'manual',
    })
  let res = await send()
  const retryAfter = Number(res.headers.get('retry-after'))
  // A synthetic batch can fill the short participation window. Keep the same idempotency key.
  if (res.status === 429 && retryAfter > 0 && retryAfter <= 30 && /\/(attempt|spin)$/.test(path)) {
    await res.body?.cancel()
    await delay(retryAfter * 1000)
    res = await send()
  }
  const json = await res.json().catch(() => null)
  return { res, json }
}

async function event(slug, eventType, device, utmSource, journey) {
  await request(`/api/public/campaigns/${slug}/events`, {
    method: 'POST',
    device,
    body: {
      eventType,
      journey,
      deviceType: device,
      utmSource: utmSource === 'direct' ? undefined : utmSource,
    },
  })
}

async function draw(slug, device, body, respin = false) {
  const url = `/api/public/campaigns/${slug}`
  const info = await request(url)
  if (!info.res.ok) return info
  const campaign = info.json
  // Never send synthetic optional contacts the published form does not collect.
  const enabled = new Set(
    campaign.formFields.filter((field) => field.enabled).map((field) => field.key)
  )
  const { name, messenger, ...submission } = body
  if (enabled.has('name')) submission.name = name
  if (enabled.has('messenger')) submission.messenger = messenger
  const common = { revision: campaign.revision, journey: body.journey ?? randomUUID() }
  let cookie = info.res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  let selection
  if (campaign.appearance.pageLayout === 'spin_first' || campaign.appearance.allowRespin) {
    const withPhone = campaign.appearance.pageLayout === 'form_first'
    const held = await request(url + '/attempt', {
      method: 'POST',
      cookie,
      device,
      body: {
        ...common,
        action: 'draw',
        // «Подбор»: an answer to every question, as a guest would give them.
        answers: campaign.appearance.quiz?.map(
          ({ answers }) => answers[Math.floor(Math.random() * answers.length)].id
        ),
        ...(withPhone ? { phone: body.phone, pdnConsent: true } : {}),
      },
    })
    if (!held.res.ok) return held
    cookie = [cookie, ...held.res.headers.getSetCookie().map((c) => c.split(';')[0])]
      .filter(Boolean)
      .join('; ')
    if (respin && held.json.canRespin) {
      const second = await request(url + '/attempt', {
        method: 'POST',
        device,
        cookie,
        body: { ...common, action: 'respin' },
      })
      if (!second.res.ok) return second
      selection = { sectorId: second.json.winningSectorId, respun: true }
    } else selection = { sectorId: held.json.winningSectorId, respun: false }
  }
  return request(url + '/spin', {
    method: 'POST',
    device,
    cookie,
    body: { ...common, ...submission, selection },
  })
}

let phoneSeq = 0
function nextPhone() {
  phoneSeq += 1
  const n = String(100 + phoneSeq).padStart(4, '0')
  return `+7 (900) 000-${n.slice(0, 2)}-${n.slice(2)}`
}

async function signIn(email, password) {
  const { res } = await request('/api/auth/sign-in/email', {
    method: 'POST',
    body: { email, password },
  })
  if (!res.ok) throw new Error(`Demo sign-in failed: HTTP ${res.status}`)
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
}

const { res: health } = await request('/api/public/campaigns/first-visit')
if (!health.ok) {
  console.error(
    `ERROR: ${BASE} does not serve the demo campaigns (HTTP ${health.status}). Run \`pnpm db:seed -- --reset\` against the database this server uses.`
  )
  process.exit(1)
}

// Verify both seeded accounts before generating any activity.
const adminCookie = await signIn(admin.email, admin.password)
const receptionCookie = await signIn(reception.email, reception.password)

// 1. Visitors: page opens on every published campaign, a spin for some of them.
const plan = [
  { slug: 'bellarti-winter', opens: 46, spins: 14, bookings: 4 },
  { slug: 'first-visit', opens: 24, spins: 7, bookings: 2 },
  { slug: 'evening-glow', opens: 15, spins: 0, bookings: 0 },
  { slug: 'new-year-evening', opens: 19, spins: 9, bookings: 0 },
  { slug: 'gift-finder', opens: 22, spins: 11, bookings: 4 },
  { slug: 'morpheus-autumn', opens: 31, spins: 0, bookings: 0 },
]

const issued = new Set()
let patientIndex = 0
for (const { slug, opens, spins, bookings } of plan) {
  if (!(await request('/api/public/campaigns/' + slug)).res.ok) continue
  const before = issued.size
  const entries = Array.from({ length: opens }, () => randomUUID())
  for (let i = 0; i < opens; i += 1) {
    await event(slug, 'wheel_open', deviceFor(), weighted(CHANNELS[slug]), entries[i])
    // Everyone who takes part has typed a phone number; about as many again give up on the form.
    if (spins && i < spins * 1.6)
      await event(slug, 'form_start', deviceFor(), weighted(CHANNELS[slug]), entries[i])
  }
  for (let i = 0; i < spins; i += 1) {
    const [name, messenger] = PATIENTS[patientIndex % PATIENTS.length]
    patientIndex += 1
    const device = deviceFor()
    const utmSource = weighted(CHANNELS[slug])
    const { res, json } = await draw(
      slug,
      device,
      {
        journey: entries[i],
        idempotencyKey: randomUUID(),
        phone: nextPhone(),
        name,
        messenger,
        pdnConsent: true,
        attribution: {
          ...(utmSource === 'direct'
            ? {}
            : { utmSource, utmMedium: utmSource === 'qr_clinic' ? 'offline' : 'social' }),
          entryUrl: `${BASE}/c/${slug}`,
          deviceType: device,
        },
      },
      i % 3 === 1
    )
    if (!res.ok) {
      console.warn(`  spin ${slug}: HTTP ${res.status} ${json?.error?.code ?? ''}`)
      continue
    }
    await event(slug, 'wheel_spin', device, utmSource, entries[i])
    await event(slug, 'certificate_shown', device, utmSource, entries[i])
    issued.add(json.entitlement.id)
  }
  for (let i = 0; i < bookings; i += 1) {
    await event(slug, 'sqns_booking_click', deviceFor(), weighted(CHANNELS[slug]), entries[i])
  }
  console.log(`  ${slug}: ${opens} opens, ${issued.size - before} certificates issued`)
}

// 2. Staff: the desk redeems, the marketer works the list.
const { json: list } = await request('/api/admin/leads', {
  method: 'POST',
  body: { pageSize: 200 },
  cookie: adminCookie,
})
const leads = (list?.items ?? list?.leads ?? []).filter(
  (l) => issued.has(l.entitlementId) && l.status === 'ISSUED'
)

const REDEEM_NOTES = ['Условия проверены', 'Код предъявлен гостем', '']
let redeemed = 0
let voided = 0
let followed = 0
for (const [index, lead] of leads.entries()) {
  if (index % 3 === 0 && redeemed < 7) {
    const { res } = await request(`/api/admin/entitlements/${lead.entitlementId}/redeem`, {
      method: 'POST',
      cookie: receptionCookie,
      body: { note: REDEEM_NOTES[redeemed % REDEEM_NOTES.length] },
    })
    if (res.ok) {
      redeemed += 1
      await request(`/api/admin/leads/${lead.opaqueId}/followup`, {
        method: 'PATCH',
        cookie: adminCookie,
        body: { followUpStatus: 'WON' },
      })
      continue
    }
  }
  if (index === 4 && voided === 0) {
    const { res } = await request(`/api/admin/entitlements/${lead.entitlementId}/void`, {
      method: 'POST',
      cookie: adminCookie,
      body: { reason: 'Ошибка оператора' },
    })
    if (res.ok) {
      voided += 1
      continue
    }
  }
  const stage = pick(['NEW', 'NEW', 'CONTACTED', 'CONTACTED', 'BOOKED', 'LOST'])
  if (stage !== 'NEW') {
    const note =
      stage === 'BOOKED'
        ? 'Договорились о записи'
        : stage === 'LOST'
          ? 'Не дозвонились'
          : 'Перезвонить позднее'
    const { res } = await request(`/api/admin/leads/${lead.opaqueId}/followup`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { followUpStatus: stage, followUpNote: note },
    })
    if (res.ok) followed += 1
  }
}

console.log(
  `Demo activity on ${BASE}: ${issued.size} certificates issued, ${redeemed} redeemed, ${voided} voided, ${followed} follow-ups.`
)

// 3. Stress cases for the redeem desk, after the loop above so it cannot redeem or void them.
//    Two phones share the last four digits (search «5577» finds both); every guest
//    of `open-days` gets the shared code OPENDAYS; one certificate is past its date.
const STRESS = [
  {
    name: 'Анастасия-Мирослава Константиновна Голенищева-Кутузова-Оболенская',
    phone: '+7 (900) 001-55-77',
    slugs: ['bellarti-winter', 'first-visit', 'open-days'],
  },
  {
    name: 'Елизавета-Александра Святославовна Преображенская-Белозерская',
    phone: '+7 (900) 002-55-77',
    slugs: ['open-days', 'first-visit'],
  },
  { name: 'Демо Гость', phone: '+7 (900) 003-12-34', slugs: ['open-days'] },
]
const stressIds = new Set()
const hasShared = (await request('/api/public/campaigns/open-days')).res.ok
for (const { name, phone, slugs } of STRESS) {
  for (const slug of slugs) {
    if (slug === 'open-days' && !hasShared) continue
    const { res, json } = await draw(slug, 'mobile', {
      idempotencyKey: randomUUID(),
      phone,
      name,
      pdnConsent: true,
      attribution: { entryUrl: `${BASE}/c/${slug}`, deviceType: 'mobile' },
    })
    if (res.ok) stressIds.add(json.entitlement.id)
    else console.warn(`  stress spin ${slug}: HTTP ${res.status} ${json?.error?.code ?? ''}`)
  }
}

// The shared code redeemed for one guest: the desk sees «Уже погашен» next to the others.
if (hasShared) {
  const { json: shared } = await request('/api/admin/redeem/lookup', {
    method: 'POST',
    body: { q: 'OPENDAYS', phone: '1234' },
    cookie: receptionCookie,
  })
  const sharedItem = shared?.matches?.find(
    (m) => stressIds.has(m.entitlementId) && m.status === 'ISSUED'
  )
  if (sharedItem) {
    await request(`/api/admin/entitlements/${sharedItem.entitlementId}/redeem`, {
      method: 'POST',
      cookie: receptionCookie,
      body: { note: 'Код предъявлен гостем' },
    })
  }
}

// EXPIRED cannot be reached through the API without waiting out the validity: back-date the
// `first-visit` certificates of the 5577 guests in the database this server uses.
// A server on another port usually runs its own database: then DATABASE_PATH must name it.
try {
  if (process.env.DEMO_BASE_URL && !process.env.DATABASE_PATH)
    throw new Error('set DATABASE_PATH to the database of the server at DEMO_BASE_URL')
  const { default: Database } = await import('better-sqlite3')
  const { DAY_MS, formatMskDateYmd, mskDateEndInclusiveMs } =
    await import('../shared/domain/msk.ts')
  const endOfToday = mskDateEndInclusiveMs(formatMskDateYmd(Date.now()))
  const sqlite = new Database(dbPath, { fileMustExist: true })
  const expired = sqlite
    .prepare(
      `UPDATE entitlements SET expires_at_ms = ?
        WHERE campaign_id = 'cmp-first-visit' AND status = 'ISSUED'
          AND id IN (SELECT value FROM json_each(?)) AND lead_id IN (SELECT id FROM leads WHERE canonical_phone LIKE '%5577')`
    )
    .run(endOfToday - 3 * DAY_MS, JSON.stringify([...stressIds])).changes
  // Keep one near-expiry certificate for the desk.
  sqlite
    .prepare(
      `UPDATE entitlements SET expires_at_ms = ?
        WHERE campaign_id = 'cmp-bellarti-winter' AND status = 'ISSUED'
          AND id IN (SELECT value FROM json_each(?)) AND lead_id IN (SELECT id FROM leads WHERE canonical_phone LIKE '%0015577')`
    )
    .run(endOfToday + 2 * DAY_MS, JSON.stringify([...stressIds]))
  sqlite.close()
  if (expired === 0)
    console.warn(`  no certificate back-dated in ${dbPath}: is it the server's DB?`)
  console.log(`Stress cases: ${stressIds.size} certificates, ${expired} back-dated to EXPIRED.`)
} catch (error) {
  console.warn(`  EXPIRED case skipped: ${error.message}`)
}
