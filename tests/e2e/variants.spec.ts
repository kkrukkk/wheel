import { expect, test } from '@playwright/test'
import { signIn } from './sign-in'
import sharp from 'sharp'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'

test('SSR keeps one first screen, readable terms and a single attributed journey', async ({
  page,
  context,
  request,
  baseURL,
}, info) => {
  const width = page.viewportSize()!.width
  const headers = { origin: baseURL! }
  const login = await signIn(page.request, baseURL!)
  expect(login.ok(), 'sign-in ' + login.status()).toBe(true)
  const slug = 'layout-' + width + '-' + info.repeatEachIndex + '-' + info.retry
  const creation = await page.request.post('/api/admin/campaigns', {
    headers,
    data: { name: 'Первые экраны ' + width, slug },
  })
  expect(creation.ok()).toBe(true)
  const { campaign } = await creation.json()
  const draft = campaign.editor
  const endpoint = '/api/admin/campaigns/' + campaign.id
  const api = '/api/public/campaigns/' + slug
  const path = '/c/' + slug
  expect(draft.appearance.compareLayouts).toBe(false)
  draft.appearance.compareLayouts = true
  for (const field of draft.form.fields) {
    if (field.key === 'name' || field.key === 'messenger') field.enabled = true
  }
  draft.legal.rulesUrl = 'https://reme-clinic.ru/rules'
  draft.legal.rulesDocument =
    'Тестовые правила <b>для гостя</b>. ' + 'Действует одна попытка. '.repeat(100).trim()
  const saved = await page.request.patch(endpoint, { headers, data: draft })
  expect(saved.ok()).toBe(true)
  const { editRevision } = (await saved.json()).campaign.editor
  const publication = await page.request.post(endpoint + '/publish', {
    headers,
    data: { editRevision },
  })
  expect(publication.ok()).toBe(true)
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const redirect = await request.get('/c/' + slug.toUpperCase() + '?embed=1', { maxRedirects: 0 })
    expect(redirect.status()).toBe(302)
    expect(redirect.headers().location).toBe(path + '?embed=1')
    expect(redirect.headers()['set-cookie'] ?? '').not.toContain('reme_layout_')
    const initial = await page.goto(path + '?utm_source=TeLeGrAm&yclid=Mixed12&secret=ignored', {
      waitUntil: 'networkidle',
    })
    const assignment = (await context.cookies()).find(({ name }) => name.startsWith('reme_layout_'))
    expect(assignment?.httpOnly).toBe(true)
    expect(await initial!.headerValue('set-cookie')).toMatch(/reme_layout_.*SameSite=Lax/i)
    const dto = await (await page.request.get(api)).json()
    const { revision } = dto
    const mode = dto.appearance.pageLayout
    expect(['form_first', 'spin_first']).toContain(mode)
    expect(dto.legal).not.toHaveProperty('pdnDocument')
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      'content',
      /viewport-fit=cover/
    )
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', baseURL + path)
    const coverUrl = await page.locator('meta[property="og:image"]').getAttribute('content')
    expect(coverUrl).toContain('/og.jpg')
    const cover = await request.get(coverUrl!)
    expect(cover.headers()['content-type']).toContain('image/jpeg')
    const data = await cover.body()
    expect(data.byteLength).toBeLessThan(250000)
    expect(await sharp(data).metadata()).toMatchObject({ format: 'jpeg', width: 1200, height: 630 })
    const stale = await request.get(api + '/document?kind=rules&revision=' + (revision + 1))
    expect(stale.status()).toBe(409)
    expect(await stale.json()).toMatchObject({
      error: { code: 'OFFER_CHANGED', requestId: expect.any(String) },
    })
    expect((await request.get(api + '/document?kind=privacy&revision=' + revision)).status()).toBe(
      400
    )
    const phone = '+7900003' + String(width + info.repeatEachIndex).padStart(4, '0')
    const attempt = { revision, action: 'draw', phone, pdnConsent: true }
    expect(
      (
        await page.request.post(api + '/attempt', {
          headers,
          data: { ...attempt, companyWebsite: 'spam' },
        })
      ).status()
    ).toBe(400)
    const unassigned = await request.post(api + '/attempt', { headers, data: attempt })
    expect(await unassigned.json()).toMatchObject({ error: { code: 'OFFER_CHANGED' } })

    await page.goto(path, { waitUntil: 'networkidle' })
    expect((await context.cookies()).find(({ name }) => name === assignment!.name)?.value).toBe(
      assignment!.value
    )
    const rules = page.getByRole('link', { name: 'Правила акции' })
    await rules.click()
    const dialog = page.getByRole('dialog', { name: 'Правила акции' })
    await expect(dialog).toContainText(draft.legal.rulesDocument)
    await expect(dialog.locator('b')).toHaveCount(0)
    const body = dialog.locator('.dialog-body')
    expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
    await body.evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(dialog.getByRole('button', { name: 'Закрыть диалог' })).toBeInViewport()
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    await page.keyboard.press('Escape')
    await expect(rules).toBeFocused()
    if (width === 1440) {
      await page.setViewportSize({ width: 568, height: 320 })
      await rules.click()
      const close = dialog.getByRole('button', { name: 'Закрыть диалог' })
      await close.focus()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      await expect(close).toBeFocused()
      await expect(close).toBeInViewport({ ratio: 1 })
      await page.keyboard.press('Escape')
      await page.setViewportSize({ width: 1440, height: 900 })
    }
    if (mode === 'spin_first' && width < 896)
      await page.getByRole('button', { name: 'Крутить колесо' }).click()

    const input = page.locator('input[type=tel]')
    await input.fill('123')
    const submit = page.locator('.campaign-contact-submit')
    const actions = page.locator('.campaign-actions')
    const formHeight = (await actions.boundingBox())!.height
    const fields = await actions
      .locator('.campaign-control, .campaign-checkbox, button[type=submit]')
      .evaluateAll((items) =>
        items.map((item) => {
          const { top, bottom, height } = item.getBoundingClientRect()
          return { top, bottom, height }
        })
      )
    expect(fields).toHaveLength(5)
    await expect(actions.locator('.campaign-optional')).toHaveText(['По желанию', 'По желанию'])
    const messenger = actions.locator('input[name=messenger]')
    await expect(messenger).toHaveAttribute('placeholder', 'Telegram или MAX')
    await messenger.fill('@example')
    await expect(actions.locator('.campaign-optional')).toHaveCount(1)
    await messenger.clear()
    await expect(actions.locator('.campaign-optional')).toHaveCount(2)
    await input.focus()
    const gaps = fields.slice(1).map((rect, index) => Math.round(rect.top - fields[index]!.bottom))
    // The 48px consent target carries most of its spacing around the visible square.
    expect(gaps).toEqual([8, 8, 2, 2])
    expect(fields[3]!.height).toBeGreaterThanOrEqual(44)
    await input.blur()
    await expect(input).toHaveAttribute('aria-invalid', 'true')
    // The inline error keeps the claim at its original height.
    expect((await actions.boundingBox())!.height).toBe(formHeight)
    await input.fill(phone)
    await expect(input).not.toHaveAttribute('aria-invalid', 'true')
    expect((await actions.boundingBox())!.height).toBe(formHeight)
    const value = await input.inputValue()
    const consent = page.getByRole('link', { name: 'обработку данных' })
    await consent.click()
    const pdn = page.getByRole('dialog', { name: 'Согласие на обработку данных' })
    await expect(pdn).toContainText(draft.legal.pdnDocument)
    await pdn.getByRole('button', { name: 'Закрыть диалог' }).click()
    await expect(consent).toBeFocused()
    await expect(input).toHaveValue(value)
    const checkbox = page.getByRole('checkbox')
    await expect(checkbox).not.toBeChecked()
    await checkbox.check()
    const [spin] = await Promise.all([page.waitForRequest('**/spin'), submit.click()])
    expect(spin.postDataJSON().attribution).toEqual({
      utmSource: 'telegram',
      yclid: 'Mixed12',
      deviceType: expect.any(String),
    })
    await expect(page.locator('[data-booking]')).toBeVisible()
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        get() {
          throw new Error('Unavailable')
        },
      })
      document.execCommand = (command) =>
        command === 'copy' && !!document.querySelector('textarea:focus')
    })
    await page.getByRole('button', { name: 'Копировать', exact: true }).click()
    await expect(page.getByText('Промокод скопирован')).toBeAttached()
    const overview = '/api/admin/analytics/overview?period=all&campaignId=' + campaign.id
    await expect
      .poll(async () => (await (await page.request.get(overview)).json()).cohorts)
      .toContainEqual(
        expect.objectContaining({ mode, entries: 1, focused: 1, landed: 1, copied: 1, issued: 1 })
      )
    const report = await (await page.request.get(overview)).json()
    expect(report.comparisons).toEqual(
      width < 896 ? [{ mode, revision, entries: 1, issued: 1, redeemed: 0 }] : []
    )
    if (width < 896) {
      await page.goto('/admin/analytics?campaignId=' + campaign.id)
      await expect(
        page.getByRole('table', { name: 'Результаты сравнения первых экранов' })
      ).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await assertZeroAxeViolations(page)
    }
  } finally {
    await page.request.post(endpoint + '/end', { headers })
  }
})
