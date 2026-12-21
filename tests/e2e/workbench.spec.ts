import { expect, test, type Locator } from '@playwright/test'
import { signIn } from './sign-in'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'
import { capture } from './capture'

// Normalize the fit-to-pane transform, keeping the actual browser's text and line breaks.
// Wedge labels follow the measured diameter and font, so wait until the wheel has both.
async function campaignLayout(root: Locator) {
  await expect(root.locator('[data-wheel-rim]')).toBeVisible()
  await expect(root.locator('[data-wheel-rim] svg[data-ready]')).toBeAttached()
  return root.evaluate(async (el) => {
    await document.fonts.ready
    const box = el.getBoundingClientRect()
    const scale = box.width / el.offsetWidth
    return [
      '#campaign-contact-heading',
      'input[type=tel]',
      '.campaign-contact-submit',
      '[data-wheel-rim]',
    ].map((selector) => {
      const target = el.querySelector<HTMLElement>(selector)!
      const rect = target.getBoundingClientRect()
      return {
        text: target.innerText,
        bounds: [rect.left - box.left, rect.top - box.top, rect.width, rect.height].map(
          (px) => px / scale
        ),
      }
    })
  })
}

test('a marketer adapts a template and the published phone, button and wheel match the preview', async ({
  page,
  baseURL,
}, info) => {
  test.slow()
  const width = page.viewportSize()!.width
  const narrow = width < 1024
  const staff = await signIn(page.request, baseURL!)
  expect(staff.ok()).toBe(true)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/admin/campaigns')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const tab = (name: string) => page.getByRole('tab', { name, exact: true })
  const original = page.locator('[data-campaign-row="cmp-bellarti-winter"]')
  await original.getByRole('button', { name: /Ещё действия/ }).click()
  const copied = page.waitForResponse((r) => r.url().endsWith('/clone'))
  await page.getByRole('menuitem', { name: 'Дублировать' }).click()
  const { campaign: copy } = await (await copied).json()
  const row = page.locator('[data-campaign-row="' + copy.id + '"]')
  await row.getByRole('link', { name: 'Настроить' }).click()
  const title = 'Весенний визит ' + width
  const end = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10)
  await page.getByLabel(/Название акции \(для сотрудников\)/).fill(title)
  await page.getByLabel(/Дата окончания/).fill(end)
  if (narrow) await tab('Превью').click()
  const sector = page.getByRole('button', { name: /^Изменить сектор/ }).nth(1)
  if (narrow) await sector.tap()
  else await sector.press('Enter')
  const field = page.getByRole('textbox', { name: /Надпись на колесе/ })
  await expect(field).toBeFocused()
  await expect(field).toHaveValue(copy.editor.sectors[1].shortLabel)
  await button('Все призы').click()
  await page.getByRole('tab', { name: /^Подарки/ }).click()
  await page
    .getByRole('button', { name: /Настроить приз/ })
    .first()
    .click()
  await page.getByRole('textbox', { name: /Надпись на колесе/ }).fill('Бонус')
  await button('Лимит').click()
  await page.getByLabel('Максимум выдач').fill('9')
  const featured = page.getByRole('switch', { name: /Выделить на колесе/ })
  if ((await featured.getAttribute('aria-checked')) !== 'true') await featured.click()
  const settings = page.getByRole('region', { name: 'Настройки акции' })
  await settings.evaluate((panel) => {
    panel.scrollTop = panel.scrollHeight
  })
  await tab(narrow ? 'Стиль' : 'Оформление').click()
  await expect(settings).toHaveJSProperty('scrollTop', 0)
  await expect(
    settings.getByRole('heading', { name: 'Фирменное оформление Re’Me' })
  ).toBeInViewport()
  await page.getByText('Цвета колеса', { exact: true }).click()
  await button('Слива').click()
  await button('Бронза').click()
  await tab('Проверка').click()
  const preview = page.locator('.campaign-page-root')
  const sample = page.getByRole('combobox', { name: 'Подарок для предпросмотра' })
  await sample.selectOption({ index: 1 })
  if (narrow) await tab('Настройки').click()
  await sample.selectOption({ index: 0 })
  const certificate = preview.locator('article')
  await expect(certificate).toContainText('Бонус')
  const states = page.getByRole('group', { name: 'Состояние сертификата' })
  for (const [label, title] of [
    ['Погашен', 'Сертификат уже использован'],
    ['Истёк', 'Срок действия истёк'],
    ['Аннулирован', 'Сертификат аннулирован'],
  ] as const) {
    if (narrow) await tab('Настройки').click()
    await states.getByRole('button', { name: label }).click()
    if (narrow) await tab('Превью').click()
    await expect(preview.getByRole('status').filter({ hasText: title })).toBeVisible()
    await expect(certificate.getByRole('button')).toHaveCount(0)
    await expect(certificate.getByText('Недействующий промокод')).toHaveCount(
      label === 'Аннулирован' ? 0 : 1
    )
    await expect(certificate.getByRole('link', { name: 'Записаться в клинику' })).toBeVisible()
    if (label === 'Аннулирован') await expect(certificate).not.toContainText('TEST-')
  }
  if (narrow) await tab('Настройки').click()
  await states.getByRole('button', { name: 'Действует' }).click()
  await tab(narrow ? 'Акция' : 'Предложение').click()
  if (narrow) await tab('Превью').click()
  else await button('Десктоп').click()
  const draft = await campaignLayout(preview)
  await button('Опубликовать').click()
  const confirm = page.getByRole('dialog')
  await expect(confirm.getByRole('group', { name: 'Колесо и фон' })).toContainText('Слива · Бронза')
  await expect(page.getByText('Акция дублирована', { exact: true })).toBeHidden()
  await expect(confirm).toContainText('лимит 9')
  await assertNoHorizontalOverflow(page)
  await assertZeroAxeViolations(page)
  await capture(page, 'workbench-review', info.project.name)
  const response = page.waitForResponse((r) => r.url().endsWith('/publish'))
  await confirm.getByRole('button', { name: 'Опубликовать акцию' }).click()
  const published = await response
  expect(published.ok()).toBe(true)
  try {
    const { campaign } = await published.json()
    expect(campaign.live).toMatchObject({ name: title, endsAtDate: end })
    expect(campaign.live.sectors[0]).toMatchObject({ stockCap: 9, issuedCount: 0, featured: true })
    await expect(confirm).toBeHidden()
    await page.goto('/?utm_source=workbench')
    await expect(page).toHaveURL('/c/' + campaign.live.slug + '?utm_source=workbench')
    await expect(preview.locator('[data-wheel-rim]')).toHaveAttribute('data-wheel-rim', 'sculpted')
    const actual = await campaignLayout(preview)
    for (const [index, block] of draft.entries()) {
      expect(actual[index]!.text).toEqual(block.text)
      for (const [axis, coordinate] of block.bounds.entries()) {
        expect(
          Math.abs(actual[index]!.bounds[axis]! - coordinate),
          'preview block ' + index + ', axis ' + axis
        ).toBeLessThanOrEqual(1)
      }
    }
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    await capture(page, 'workbench-published', info.project.name)
  } finally {
    // Projects share the fixture database. Restore the landing page for the next browser.
    const ended = await page.request.post('/api/admin/campaigns/' + copy.id + '/end', {
      headers: { origin: baseURL },
    })
    expect(ended.ok()).toBe(true)
  }
})
