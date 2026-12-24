import { expect, test } from '@playwright/test'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'
import { capture } from './capture'
import { signIn } from './sign-in'

test('after the visit the desk shows one QR, and the guest can review, book again and invite a friend', async ({
  page,
  baseURL,
  browser,
}, info) => {
  test.setTimeout(90_000)
  const project = info.project.name
  const phone = '+7900' + String(6660000 + page.viewportSize()!.width * 10 + info.retry)
  await page.goto('/c/bellarti-winter', { waitUntil: 'networkidle' })
  await page.getByLabel('Телефон для сертификата').fill(phone)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Крутить колесо' }).click()
  const certificate = page.getByRole('article')
  await expect(certificate).toBeVisible({ timeout: 15_000 })
  const code = await certificate.locator('.certificate-value').innerText()

  // The reminder names a day and the page, never the code.
  const reminder = page.getByRole('link', { name: 'Напомнить о сроке' })
  const file = await page.request.get((await reminder.getAttribute('href'))!)
  expect(file.headers()['content-type']).toBe('text/calendar; charset=utf-8')
  expect(await file.text()).toContain('BEGIN:VEVENT')
  expect(await file.text()).not.toContain(code)

  const staff = await browser.newContext({ ...info.project.use, baseURL })
  try {
    const desk = await staff.newPage()
    expect((await signIn(desk.request, baseURL!)).ok()).toBe(true)
    await desk.goto('/admin/settings', { waitUntil: 'networkidle' })
    const yandex = desk.getByLabel('Яндекс Карты')
    const save = desk.getByRole('button', { name: 'Сохранить настройки' })
    await yandex.fill('https://example.test/reviews')
    await save.click()
    await expect(desk.getByText(/Яндекс Карты: вставьте ссылку/)).toBeVisible()
    await yandex.fill('https://yandex.ru/maps/org/example/1/reviews/')
    await desk.getByLabel('2ГИС').fill('https://2gis.ru/moscow/firm/1/tab/reviews')
    await save.click()
    await expect(desk.getByText('Настройки сохранены', { exact: true })).toBeVisible()
    await assertNoHorizontalOverflow(desk)
    await assertZeroAxeViolations(desk)
    await capture(desk, 'settings-reviews', project)

    await desk.goto('/admin/redeem', { waitUntil: 'networkidle' })
    await desk.getByLabel('Код или телефон').fill(code)
    await desk.getByRole('button', { name: 'Погасить подарок' }).click()
    const qr = desk.getByRole('img', { name: 'QR-код страницы с отзывами' })
    await expect(qr).toHaveCount(0)
    await desk.getByRole('button', { name: 'Подтвердить погашение' }).click()
    await expect(qr).toBeVisible()
    await assertNoHorizontalOverflow(desk)
    await assertZeroAxeViolations(desk)
    await capture(desk, 'desk-review-qr', project)
    // The next guest at the desk never sees the previous one's code.
    await desk.getByRole('button', { name: 'Следующий гость' }).click()
    await expect(qr).toHaveCount(0)
  } finally {
    await staff.close()
  }

  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByRole('status').filter({ hasText: 'Спасибо за визит' })).toBeVisible()
  await expect(certificate.getByRole('link', { name: 'Записаться снова' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Напомнить о сроке' })).toHaveCount(0)
  await assertZeroAxeViolations(page)
  await capture(page, 'certificate-after-visit', project)

  await certificate.getByRole('link', { name: 'Оставить отзыв' }).click()
  await expect(page).toHaveURL(/\/spasibo\?c=bellarti-winter$/)
  await expect(page.getByRole('heading', { name: 'Спасибо за визит' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Яндекс Карты' })).toHaveAttribute(
    'href',
    'https://yandex.ru/maps/org/example/1/reviews/'
  )
  await expect(page.getByRole('link', { name: 'ПроДокторов' })).toHaveCount(0)
  await page.evaluate(() => {
    // The share sheet belongs to the system: without it the page copies the same address.
    Object.defineProperty(navigator, 'share', {
      value: () => Promise.reject(new DOMException('', 'NotAllowedError')),
    })
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: (text: string) => void (document.documentElement.dataset.copied = text) },
    })
  })
  await page.getByRole('button', { name: 'Позвать подругу' }).click()
  await expect(page.getByRole('button', { name: 'Ссылка скопирована' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute(
    'data-copied',
    /\/c\/bellarti-winter\?utm_source=friend$/
  )
  await assertNoHorizontalOverflow(page)
  await assertZeroAxeViolations(page)
  await capture(page, 'thanks', project)

  // An address that never existed and a draft look the same: the clinic thanks without an offer.
  for (const slug of ['nothing-here', 'spring-care']) {
    await page.goto('/spasibo?c=' + slug, { waitUntil: 'networkidle' })
    await expect(page.locator('.campaign-page-root')).toHaveAttribute(
      'data-preset',
      'reme-graphite'
    )
    await expect(page.getByRole('link', { name: '2ГИС' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Позвать подругу' })).toHaveCount(0)
  }
})
