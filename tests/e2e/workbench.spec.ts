import { expect, test, type Locator } from '@playwright/test'
import { signIn } from './sign-in'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'
import { capture } from './capture'

// Normalize the fit-to-pane transform, keeping the actual browser's text and line breaks.
async function campaignLayout(root: Locator) {
  await expect(root.locator('[data-wheel-rim]')).toBeVisible()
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
  if (!narrow) {
    const header = page
      .locator('header')
      .filter({ has: page.getByRole('heading', { name: title }) })
    const draft = header.getByText('Черновик', { exact: true })
    const dirty = header.getByText('Не сохранено', { exact: true }).filter({ visible: true })
    await expect(dirty).toBeVisible()
    const bounds = await draft.boundingBox()
    expect(await dirty.boundingBox()).toMatchObject({ y: bounds!.y, height: bounds!.height })
  }
  if (narrow) await tab('Превью').click()
  const wheel = page.locator('[data-wheel-rim]')
  await expect(wheel).toBeVisible()
  await expect(wheel.locator('[role="button"], [tabindex]')).toHaveCount(0)
  // Hit a wedge clear of the hub in the scaled preview.
  const point = await wheel.evaluate((el) => {
    const box = el.getBoundingClientRect()
    return { x: box.width * 0.76, y: box.height * 0.35 }
  })
  if (narrow) await wheel.tap({ position: point })
  else await wheel.click({ position: point })
  if (narrow) await tab('Настройки').click()
  await expect(tab(narrow ? 'Акция' : 'Предложение')).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: /^Подарки/ }).click()
  await page
    .getByRole('button', { name: /Настроить подарок/ })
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
  await button('Светлый').click()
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
    ['Погашен', 'Спасибо за визит'],
    ['Истёк', 'Срок действия истёк'],
    ['Аннулирован', 'Сертификат аннулирован'],
  ] as const) {
    if (narrow) await tab('Настройки').click()
    await states.getByRole('button', { name: label }).click()
    if (narrow) await tab('Превью').click()
    await expect(preview.getByRole('status').filter({ hasText: title })).toBeVisible()
    // A closed certificate has no code to copy. A used one, like the public one, invites a friend.
    await expect(certificate.getByRole('button')).toHaveText(
      label === 'Погашен' ? ['Позвать подругу'] : []
    )
    await expect(
      certificate.getByText(label === 'Погашен' ? 'Промокод использован' : 'Недействующий промокод')
    ).toHaveCount(label === 'Аннулирован' ? 0 : 1)
    await expect(
      certificate.getByRole('link', {
        name: label === 'Погашен' ? 'Записаться снова' : 'Записаться в клинику',
      })
    ).toBeVisible()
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
  await expect(confirm.getByRole('group', { name: 'Колесо и фон' })).toContainText(
    'Слива · Светлый'
  )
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
    const placement = page.getByRole('dialog', { name: 'Акция опубликована' })
    await expect(placement).toContainText('/c/' + campaign.live.slug)
    await placement.getByRole('tab', { name: /QR/ }).click()
    await expect(placement.getByRole('img', { name: 'QR-код' })).toBeVisible()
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

test('edits kept after a conflict can be saved', async ({ page, baseURL }, info) => {
  expect((await signIn(page.request, baseURL!)).ok()).toBe(true)
  const headers = { origin: baseURL! }
  const slug = 'conflict-' + info.project.name + '-' + info.retry
  const created = await page.request.post('/api/admin/campaigns', {
    headers,
    data: { name: 'Две вкладки', slug },
  })
  const { campaign } = await created.json()
  const endpoint = '/api/admin/campaigns/' + campaign.id
  await page.goto('/admin/campaigns/' + campaign.id + '/edit', { waitUntil: 'networkidle' })
  const name = page.getByLabel(/Название акции \(для сотрудников\)/)
  await name.fill('Моя версия')
  const other = { ...campaign.editor, name: 'Чужая версия' }
  expect((await page.request.patch(endpoint, { headers, data: other })).ok()).toBe(true)

  const save = () => page.getByRole('button', { name: /^Сохранить/ }).click()
  await save()
  const conflict = page.getByRole('dialog', { name: 'Акцию изменили в другой вкладке' })
  await expect(conflict).toContainText('Чужая версия')
  await assertZeroAxeViolations(page)
  // Closing the comparison decides nothing: the next save asks again.
  await page.keyboard.press('Escape')
  await save()
  await conflict.getByRole('button', { name: 'Оставить мои правки' }).click()
  await expect(conflict).toHaveCount(0)
  await expect(name).toHaveValue('Моя версия')
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH')
  await save()
  expect((await saved).ok()).toBe(true)
  const { campaign: after } = await (await page.request.get(endpoint)).json()
  expect(after.editor.name).toBe('Моя версия')
})

test('never locks the clinic out: the only administrator keeps the role and the account', async ({
  request,
  baseURL,
}, info) => {
  test.skip(info.project.name !== 'desktop-1440', 'Server rule, one browser is enough')
  expect((await signIn(request, baseURL!)).ok()).toBe(true)
  const { staff } = await (await request.get('/api/admin/staff')).json()
  const admins = staff.filter(
    (one: { role: string; isActive: boolean }) => one.role === 'admin_marketer' && one.isActive
  )
  expect(admins).toHaveLength(1)
  const change = (data: object) =>
    request.patch('/api/admin/staff/' + admins[0].id, { headers: { origin: baseURL! }, data })

  const demoted = await change({ role: 'reception' })
  expect(demoted.status()).toBe(409)
  expect((await demoted.json()).error.code).toBe('LAST_ADMIN_PROTECTED')
  const disabled = await change({ isActive: false })
  expect(disabled.status()).toBe(409)
  expect((await disabled.json()).error.code).toBe('SELF_DISABLE_FORBIDDEN')
  // Refused means unchanged: the session still opens an administrator's page.
  expect((await request.get('/api/admin/staff')).ok()).toBe(true)
})

test('the day starts with the guests to call, and the outcome is marked in the row', async ({
  page,
  baseURL,
}, info) => {
  const phone = '+7900' + String(5550000 + page.viewportSize()!.width * 10 + info.retry)
  await page.goto('/c/bellarti-winter', { waitUntil: 'networkidle' })
  await page.getByLabel('Телефон для сертификата').fill(phone)
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Крутить колесо' }).click()
  await expect(page.getByRole('article')).toBeVisible({ timeout: 15_000 })

  expect((await signIn(page.request, baseURL!)).ok()).toBe(true)
  await page.goto('/admin', { waitUntil: 'networkidle' })
  await expect(page).toHaveURL(/\/admin\/today$/)
  const queue = page.getByRole('region', { name: 'Кому позвонить' })
  const digits = phone.slice(-4)
  const row = queue
    .getByRole('listitem')
    .filter({ hasText: digits.slice(0, 2) + '-' + digits.slice(2) })
  await expect(row).toContainText('только что')
  await expect(row.getByRole('link', { name: /^Позвонить/ })).toHaveAttribute(
    'href',
    'tel:' + phone
  )
  await expect(
    page.getByRole('region', { name: 'Акции', exact: true }).getByRole('link').first()
  ).toBeVisible()
  await assertNoHorizontalOverflow(page)
  await assertZeroAxeViolations(page)
  await capture(page, 'today')

  await row.getByRole('button', { name: /^Итог звонка/ }).click()
  await page.getByRole('menuitem', { name: 'Записан на приём' }).click()
  await expect(row).toHaveCount(0)
  await page.goto('/admin/leads?followUpStatus=BOOKED', { waitUntil: 'networkidle' })
  await expect(page.locator('[data-lead]').first()).toContainText(digits.slice(2))
})
