import { startTildaFixture } from './tilda-fixture'
import { expect, test } from '@playwright/test'
import { buildTildaInlineSnippet, buildTildaUtmPassthroughSnippet } from '../../shared/domain/tilda'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'

test('ad tags replace the default site placement but preserve an explicit source', async ({
  page,
  baseURL,
}) => {
  const fixture = await startTildaFixture(
    () => `<a href="${baseURL}/c/a?utm_source=tilda_banner">site</a>
    <a href="${baseURL}/c/b?utm_source=custom">custom</a>${buildTildaUtmPassthroughSnippet(baseURL!)}`
  )
  try {
    await page.goto('http://127.0.0.1:3125/?utm_source=Yandex&yclid=Mixed1')
    await expect(page.getByText('site')).toHaveAttribute(
      'href',
      baseURL + '/c/a?utm_source=yandex&yclid=Mixed1'
    )
    await expect(page.getByText('custom')).toHaveAttribute(
      'href',
      baseURL + '/c/b?utm_source=custom&yclid=Mixed1'
    )
  } finally {
    fixture.close()
  }
})

test('a T123 inline block after 360px of content reveals the certificate and respects manual scroll', async ({
  page,
  baseURL,
}) => {
  const address = 'http://127.0.0.1:3125/inline'
  const width = page.viewportSize()!.width
  const snippet = buildTildaInlineSnippet({ publicOrigin: baseURL!, slug: 'bellarti-winter' })
  const fixture = await startTildaFixture(
    () =>
      '<main><h1 style="margin:0;height:360px">Клиника</h1>' +
      snippet +
      '<div style="height:750px"></div></main>'
  )
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(address, { waitUntil: 'networkidle' })
    const frame = page.frameLocator('iframe[id^="reme-wheel-"]')
    const phone = frame.locator('input[type=tel]')
    await expect(phone).toBeVisible({ timeout: 15000 })
    await expect(phone).toHaveCSS('font-size', '16px')
    await expect(
      frame.getByText(/Имеются противопоказания|Подарки и условия|^Политика/)
    ).toHaveCount(0)
    await phone.fill('+7910777' + String(width).padStart(4, '6'))
    const submit = frame.getByRole('button', { name: /Крутить колесо/ })
    await frame.getByRole('checkbox').check()
    await submit.click()
    const book = frame.locator('[data-booking]')
    await expect(book).toBeInViewport({ ratio: 1, timeout: 10000 })
    const code = (
      await frame
        .getByText(/^REME-/)
        .first()
        .innerText()
    ).trim()
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    await page.reload({ waitUntil: 'networkidle' })
    await expect(frame.getByText(code, { exact: true })).toBeVisible()
    // WebKit can restore the pre-navigation scroll position asynchronously on reload.
    // Start the gesture from the same offscreen position in all three browsers.
    await page.evaluate(() => window.scrollTo(0, 0))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    // A gesture while the visual viewport is settling must win over a pending reveal.
    await page.evaluate(() => {
      window.addEventListener('message', function onReveal(e) {
        if (e.data?.type !== 'reme-wheel:reveal') return
        window.removeEventListener('message', onReveal)
        window.dispatchEvent(new Event('wheel'))
      })
    })
    await frame
      .locator('body')
      .evaluate(() =>
        window.parent.postMessage(
          { type: 'reme-wheel:reveal', top: 600, height: 120 },
          'http://127.0.0.1:3125'
        )
      )
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 260)))
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    await page.context().clearCookies()
    await page.reload({ waitUntil: 'networkidle' })
    await expect(phone).toBeVisible({ timeout: 15000 })
    const before = await page.locator('iframe').evaluate((el) => el.style.height)
    await page.evaluate(() =>
      window.postMessage({ type: 'reme-wheel:resize', height: 11999 }, location.origin)
    )
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    )
    expect(await page.locator('iframe').evaluate((el) => el.style.height)).toBe(before)
  } finally {
    fixture.close()
  }
})

test('a cookie-blocked visitor never strands a limited gift in spin first', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'cookieEnabled', { get: () => false })
  )
  const actions: string[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/attempt')) actions.push(req.postDataJSON().action)
  })
  await page.goto('/c/first-visit', { waitUntil: 'networkidle' })
  await expect(page.getByRole('heading', { name: 'Для брони нужны cookie' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Крутить колесо' })).toHaveCount(0)
  expect(actions).not.toContain('draw')
  await assertZeroAxeViolations(page)
})

test('a guest without cookies keeps the issued code when returning to the same tab', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'cookieEnabled', { value: false })
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/c/bellarti-winter', { waitUntil: 'networkidle' })
  await expect(page.getByText(/Сохраните код после выдачи/)).toBeVisible()
  await page
    .locator('input[type=tel]')
    .fill('+7900002' + String(page.viewportSize()!.width).padStart(4, '0'))
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Крутить колесо' }).click()
  const code = await page
    .getByText(/^REME-/)
    .first()
    .innerText()
  await page.context().clearCookies()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForLoadState('networkidle')
  await expect(page.getByRole('article')).toContainText(code)
  await expect(page.getByText(/Скопируйте промокод. Без cookie/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Копировать', exact: true })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Напомнить о подарке звонком' })).toHaveCount(0)
  await expect(page.locator('[data-booking]')).toBeInViewport({ ratio: 1 })
  await assertZeroAxeViolations(page)
})
