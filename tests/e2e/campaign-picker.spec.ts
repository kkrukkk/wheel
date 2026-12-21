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
  const choices = modal.getByRole('group', { name: 'Механика' }).getByRole('button')
  await expect(choices).toHaveCount(3)
  for (const choice of await choices.all()) {
    await choice.click()
    await expect(choice).toHaveAttribute('aria-pressed', 'true')
    expect(await choice.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  }
  await assertNoHorizontalOverflow(page)
  await assertZeroAxeViolations(page)
  await modal.getByRole('button', { name: 'Создать черновик' }).click()
  await expect(page).toHaveURL(/\/admin\/campaigns\/[^/]+\/edit/)
  await expect(page.getByRole('button', { name: 'Открытка', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(page.getByLabel('Текст кнопки')).toHaveValue('Получить открытку')
})
