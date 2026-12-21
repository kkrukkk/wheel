// Opt-in local benchmark. Only use the two isolated, seeded Nitro processes.
// Timing starts at responseEnd in the page's clock, so network and rendering are separate.
import { strict as assert } from 'node:assert'
import { chromium } from '@playwright/test'
import { startFixtures } from './e2e-server.mjs'

const runs = 30
const codes = new Set()
const samples = []
const percentile = (values, quantile) =>
  Math.round([...values].sort((a, b) => a - b)[Math.ceil(quantile * values.length) - 1])
const p95 = (values) => percentile(values, 0.95)

async function elapsed(page, path, selector) {
  const result = await page.waitForFunction(
    ({ path, selector }) => {
      const timing = performance
        .getEntriesByType('resource')
        .filter((e) => e.name.endsWith(path))
        .at(-1)
      const target = document.querySelector(selector)
      if (!target || !timing?.responseEnd || target.matches(':disabled')) return false
      const rect = target.getBoundingClientRect()
      if (
        rect.top < 0 ||
        rect.bottom > innerHeight ||
        !rect.width ||
        !rect.height ||
        !target.checkVisibility({ opacityProperty: true })
      )
        return false
      return {
        network: timing.responseEnd - timing.startTime,
        render: performance.now() - timing.responseEnd,
      }
    },
    { path, selector },
    { timeout: 8000 }
  )
  return result.jsonValue()
}

async function visit(browser, spinFirst, reducedMotion, i) {
  const baseURL = spinFirst ? spinOrigin : origin
  const page = await browser.newPage({
    baseURL,
    viewport: { width: 360, height: 640 },
    isMobile: true,
    hasTouch: true,
    reducedMotion,
  })
  page.setDefaultTimeout(10000)
  try {
    const slug = spinFirst ? 'first-visit' : 'bellarti-winter'
    const mounted = page.waitForResponse((r) => r.url().endsWith('/recovery'))
    await page.goto('/c/' + slug, { waitUntil: 'domcontentloaded' })
    await mounted
    const spin = page.getByRole('button', { name: 'Крутить колесо', exact: true })
    let offer
    if (spinFirst) {
      await spin.click()
      offer = await elapsed(page, '/attempt', '.campaign-choice .campaign-cta')
      await page.getByRole('button', { name: 'Забрать этот подарок' }).click()
    }
    await page.locator('input[type=tel]').fill('+7999810' + String(i).padStart(4, '0'))
    await page.getByRole('checkbox').first().check()
    const response = page.waitForResponse((r) => r.url().endsWith('/spin'))
    await (
      spinFirst ? page.getByRole('button', { name: 'Получить сертификат', exact: true }) : spin
    ).click()
    const booking = await elapsed(page, '/spin', '[data-booking]')
    const issued = (await (await response).json()).entitlement.code
    assert.match(issued, /^REME-/)
    assert.equal(await page.getByText(issued, { exact: true }).first().isVisible(), true)
    if (!spinFirst) codes.add(issued)
    return { offer, booking }
  } finally {
    await page.close()
  }
}

async function measureRedeem(browser) {
  const page = await browser.newPage({ baseURL: origin, viewport: { width: 1440, height: 900 } })
  const times = []
  try {
    const auth = await page.request.post('/api/auth/sign-in/email', {
      headers: { origin },
      data: { email: accounts.SEED_RECEPTION_EMAIL, password: accounts.SEED_RECEPTION_PASSWORD },
    })
    assert.equal(auth.ok(), true)
    await page.goto('/admin/redeem', { waitUntil: 'networkidle' })
    const field = page.locator('#redeem-lookup-input')
    for (const code of [...codes].slice(0, 20)) {
      const start = performance.now()
      await field.fill(code)
      await field.press('Enter')
      await page.getByRole('button', { name: 'Погасить подарок' }).click()
      await page.getByRole('button', { name: 'Подтвердить погашение', exact: true }).click()
      await page.getByRole('status').filter({ hasText: 'Погашен' }).waitFor()
      times.push(performance.now() - start)
    }
    assert.equal(times.length, 20)
    const median = percentile(times, 0.5)
    console.log('Погашено', times.length, 'медиана, мс', median, 'p95, мс', p95(times))
    assert.ok(median <= 10000)
  } finally {
    await page.close()
  }
}

const { stop, origin, spinOrigin, accounts } = await startFixtures(3133)
try {
  const browser = await chromium.launch()
  try {
    let index = 0
    for (const spinFirst of [false, true]) {
      for (const motion of ['reduce', 'no-preference']) {
        const rows = []
        for (let i = 0; i < runs; i++) rows.push(await visit(browser, spinFirst, motion, ++index))
        const booking = p95(rows.map((r) => r.booking.render))
        const offer = spinFirst ? p95(rows.map((r) => r.offer.render)) : 0
        console.log(spinFirst ? 'spin_first' : 'form_first', motion, 'n', rows.length, 'p95, мс', {
          booking,
          offer,
          network: p95(rows.map((r) => r.booking.network)),
        })
        const limit = motion === 'reduce' ? 500 : 3200
        samples.push(booking <= (spinFirst ? 500 : limit) && offer <= limit)
      }
    }
    assert.equal(codes.size, runs * 2)
    await measureRedeem(browser)
    assert.ok(samples.every(Boolean), 'Превышено время перехода')
  } finally {
    await browser.close()
  }
} finally {
  await stop()
}
