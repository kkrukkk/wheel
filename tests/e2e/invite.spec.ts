import { expect, test } from '@playwright/test'
import { DAY_MS, formatMskDateYmd } from '../../shared/domain/msk'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'
import { capture } from './capture'
import { signIn } from './sign-in'

test('a marketer turns a wheel into an invitation, a guest keeps the evening and the desk marks the arrival', async ({
  page,
  baseURL,
  browser,
}, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local campaigns only')
  test.setTimeout(90_000)
  const project = info.project.name
  const narrow = page.viewportSize()!.width < 1024
  const slug = `evening-${page.viewportSize()!.width}-${info.retry}`
  const date = formatMskDateYmd(Date.now() + 5 * DAY_MS)

  const staff = await browser.newContext({ ...info.project.use, baseURL })
  const desk = await staff.newPage()
  let endpoint = ''
  try {
    expect((await signIn(desk.request, baseURL!)).ok()).toBe(true)
    const created = await desk.request.post('/api/admin/campaigns', {
      headers: { origin: baseURL! },
      data: { slug, mechanic: 'wheel', name: 'Вечер в клинике' },
    })
    const { campaign } = await created.json()
    endpoint = `/api/admin/campaigns/${campaign.id}`
    const event = (path: string) =>
      page.request.get(`/api/public/campaigns/${path}/event?revision=1`)
    await desk.goto(`/admin/campaigns/${campaign.id}/edit`, { waitUntil: 'networkidle' })
    const settings = desk.getByRole('region', { name: 'Настройки акции' })

    await settings.getByRole('button', { name: 'Приглашение', exact: true }).click()
    await expect(settings.getByText('Первый шаг', { exact: true })).toHaveCount(0)
    await settings.getByRole('switch', { name: 'Это мероприятие' }).click()
    await settings.getByLabel('Дата', { exact: true }).fill(date)
    await settings.getByLabel('Начало (МСК)').fill('19:00')
    await expect(settings.getByLabel('Место')).toHaveValue(/Берёзовой Рощи/)
    await settings.getByLabel('Заголовок страницы').fill('Вечер в Re’Me')
    expect((await event(slug)).status()).toBe(404)
    await expect(settings.getByLabel('Текст кнопки')).toHaveValue('Получить приглашение')
    await assertNoHorizontalOverflow(desk)
    await assertZeroAxeViolations(desk)
    await capture(desk, 'invite-editor', project)

    // A wheel has many gifts, an invitation keeps one of them.
    await desk.getByRole('tab', { name: /Подарки/ }).click()
    await expect(settings.getByText('В приглашении один подарок.')).toBeVisible()
    await assertZeroAxeViolations(desk)
    await settings
      .getByRole('button', { name: /^Оставить подарок/ })
      .first()
      .click()
    await expect(settings.getByRole('heading', { name: 'Подарок', exact: true })).toBeVisible()
    await expect(settings.getByText('Запись по сертификату')).toHaveCount(0)
    await settings.getByRole('button', { name: 'Лимит', exact: true }).click()
    await settings.locator('[data-field="sectors.stockCap"] input').fill('2')
    await desk.getByRole('tab', { name: /Проверка/ }).click()
    await expect(settings.getByText(/^Приглашение\s· .*19:00$/)).toBeVisible()
    await assertZeroAxeViolations(desk)

    await desk.getByRole('button', { name: 'Опубликовать', exact: true }).first().click()
    await desk
      .getByRole('dialog')
      .getByRole('button', { name: /Опубликовать/ })
      .click()
    // The link and the QR code open once the campaign is live.
    await expect(desk.getByRole('dialog', { name: 'Акция опубликована' })).toBeVisible()

    // Only a published event has a calendar: not a wheel, and not an edition that never was.
    expect((await event('bellarti-winter')).status()).toBe(404)
    expect((await event(slug)).status()).toBe(200)
    await page.goto('/c/' + slug, { waitUntil: 'networkidle' })
    await expect(page.getByRole('heading', { level: 1, name: 'Вечер в Re’Me' })).toBeVisible()
    await expect(page.getByText(/, 19:00$/)).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    await capture(page, 'invite-page', project)
    // The whole form is on the first screen of a phone.
    const submit = page.getByRole('button', { name: 'Получить приглашение' })
    if (page.viewportSize()!.height > 800) await expect(submit).toBeInViewport({ ratio: 1 })

    await page
      .getByLabel('Телефон для приглашения')
      .fill('+7900' + String(6550000 + page.viewportSize()!.width * 10 + info.retry))
    await page.getByRole('checkbox').check()
    await submit.click()
    const ticket = page.getByRole('article')
    const code = await ticket.locator('.certificate-value').innerText()
    await expect(ticket.getByRole('link', { name: /Записаться/ })).toHaveCount(0)
    const calendar = ticket.getByRole('link', { name: 'В календарь' })
    const file = await page.request.get((await calendar.getAttribute('href'))!)
    expect(file.headers()['content-type']).toBe('text/calendar; charset=utf-8')
    const text = await file.text()
    expect(text).toContain(`DTSTART:${date.replaceAll('-', '')}T160000Z`)
    expect(text).not.toContain(code)
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    await capture(page, 'invite-ticket', project)

    // The same address brings the ticket back.
    await page.reload({ waitUntil: 'networkidle' })
    await expect(ticket.locator('.certificate-value')).toHaveText(code)

    await desk.goto('/admin/redeem', { waitUntil: 'networkidle' })
    await desk.getByLabel('Код или телефон').fill(code)
    await expect(desk.getByText(/19:00\s·\sRe’Me/)).toBeVisible()
    await desk.getByRole('button', { name: 'Отметить приход' }).click()
    await desk.getByRole('button', { name: 'Подтвердить приход' }).click()
    await expect(desk.getByText('Приход отмечен', { exact: true }).first()).toBeVisible()
    await assertZeroAxeViolations(desk)
    if (narrow) await assertNoHorizontalOverflow(desk)

    await page.reload({ waitUntil: 'networkidle' })
    await expect(page.getByRole('status').filter({ hasText: 'Рады вас видеть' })).toBeVisible()
    await assertZeroAxeViolations(page)
  } finally {
    // The address without a path leads to the newest open campaign: leave the seeded one there.
    if (endpoint) await desk.request.post(endpoint + '/end', { headers: { origin: baseURL! } })
    await staff.close()
  }
})
