import { test, expect } from '@playwright/test'
import { signIn } from './sign-in'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'

test('campaign search and mechanic choices stay usable inside a narrow dialog', async ({
  page,
  baseURL,
}) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local draft only')
  expect((await signIn(page.request, baseURL!)).ok()).toBe(true)
  if (page.viewportSize()!.width === 360) await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/admin/campaigns', { waitUntil: 'networkidle' })
  const search = page.getByRole('searchbox', { name: 'Поиск по названию или адресу акции' })
  expect((await search.boundingBox())!.width).toBeGreaterThan(112)
  const filtered = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return url.pathname === '/api/admin/campaigns' && url.search.includes('BELLARTI')
  })
  await search.fill('BELLARTI')
  expect((await filtered).ok()).toBe(true)
  await expect(page.getByText(/BELLARTI «Белая коза»/i).first()).toBeVisible()
  await page.getByRole('button', { name: 'Новая акция', exact: true }).click()
  const modal = page.getByRole('dialog', { name: 'Новая акция Re’Me Clinic' })
  const themes = modal.getByRole('group', { name: 'Оформление акции' }).getByRole('button')
  await expect(themes).toHaveText([
    'Графит и золото',
    'Тёмная вишня',
    'Обсидиан и шампань',
    'Новогодняя хвоя',
    'Ночной рубин',
    'Сапфировая ночь',
    'Аметист',
    'Малахит',
    'Кофе и янтарь',
  ])
  const choices = modal.getByRole('group', { name: 'Механика' }).getByRole('button')
  await expect(choices).toHaveText(['Колесо', 'Конверт', 'Скретч-карта', 'Подбор', 'Приглашение'])
  for (const choice of await choices.all()) {
    await choice.click()
    await expect(choice).toHaveAttribute('aria-pressed', 'true')
    expect(await choice.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  await assertNoHorizontalOverflow(page)
  await assertZeroAxeViolations(page)
  await modal.getByRole('button', { name: 'Скретч-карта', exact: true }).click()
  await modal.getByRole('button', { name: 'Создать черновик' }).click()
  await expect(page).toHaveURL(/\/admin\/campaigns\/[^/]+\/edit/)
  await expect(page.getByRole('button', { name: 'Скретч-карта', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(page.getByLabel('Текст кнопки')).toHaveValue('Узнать подарок')
})

test('an empty workspace offers the first campaign instead of an empty list', async ({
  page,
  baseURL,
}) => {
  expect((await signIn(page.request, baseURL!)).ok()).toBe(true)
  await page.goto('/admin/today', { waitUntil: 'networkidle' })
  const counts = { ALL: 0, ACTIVE: 0, PAUSED: 0, DRAFT: 0, ENDED: 0, ARCHIVED: 0 }
  await page.route(/\/api\/admin\/campaigns\?/, (route) =>
    route.fulfill({ json: { campaigns: [], counts, total: 0, totalPages: 1, page: 1 } })
  )
  const menu = page.getByRole('button', { name: 'Меню разделов' })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('link', { name: 'Акции', exact: true }).click()
  const first = page.getByRole('region', { name: 'Первая акция' })
  await expect(first).toBeVisible()
  await expect(
    first.getByRole('group', { name: 'Оформление акции' }).getByRole('button')
  ).toHaveCount(9)
  await expect(first.getByRole('button', { name: 'Создать черновик' })).toBeVisible()
  await expect(page.getByPlaceholder('Поиск по названию…')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Новая акция' })).toHaveCount(0)
  await assertNoHorizontalOverflow(page)
  await assertZeroAxeViolations(page)
})
