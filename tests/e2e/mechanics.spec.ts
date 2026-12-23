import { expect, test, type APIRequestContext } from '@playwright/test'
import { signIn } from './sign-in'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'

async function publishPaperCampaign(
  api: APIRequestContext,
  headers: { origin: string },
  slug: string,
  mechanic: 'envelope' | 'scratch',
  layout: 'spin_first' | 'form_first',
  allowRespin = layout === 'spin_first'
) {
  const create = await api.post('/api/admin/campaigns', {
    headers,
    data: { mechanic, slug },
  })
  expect(create.ok()).toBe(true)
  const { campaign } = await create.json()
  const endpoint = '/api/admin/campaigns/' + campaign.id
  const draft = campaign.editor
  expect(draft.appearance.mechanic).toBe(mechanic)
  draft.appearance.pageLayout = layout
  draft.appearance.allowRespin = allowRespin
  const save = await api.patch(endpoint, { headers, data: draft })
  expect(save.ok()).toBe(true)
  const { editRevision } = (await save.json()).campaign.editor
  expect((await api.post(endpoint + '/publish', { headers, data: { editRevision } })).ok()).toBe(
    true
  )
  return endpoint
}

test('keeps what a guest types before the scripts arrive', async ({ page }) => {
  let arrive = () => {}
  const arrived = new Promise<void>((resolve) => (arrive = resolve))
  await page.route('**/_nuxt/*.js', async (route) => {
    await arrived
    await route.continue()
  })
  await page.goto('/c/bellarti-winter', { waitUntil: 'commit' })
  const phone = page.getByLabel('Телефон для сертификата')
  const submit = page.getByRole('button', { name: 'Крутить колесо' })
  await phone.pressSequentially('89001234567')
  await expect(submit).toBeDisabled()
  arrive()
  await expect(submit).toBeEnabled()
  await expect(phone).toHaveValue('+7 (900) 123-45-67')
  await expect(phone).toBeFocused()
})

test('envelope and scratch card reveal one server result and recover it', async ({
  page,
  baseURL,
}, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local campaigns only')
  test.slow()
  const width = page.viewportSize()!.width
  const headers = { origin: baseURL! }
  expect((await signIn(page.request, baseURL!)).ok()).toBe(true)
  for (const mechanic of ['envelope', 'scratch'] as const) {
    const slug = mechanic + '-' + width + '-' + info.repeatEachIndex + '-' + info.retry
    const scratch = mechanic === 'scratch'
    const endpoint = await publishPaperCampaign(
      page.request,
      headers,
      slug,
      mechanic,
      scratch ? 'spin_first' : 'form_first'
    )
    try {
      await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
      await page.goto('/c/' + slug, { waitUntil: 'networkidle' })
      const stage = page.locator('[data-mechanic="' + mechanic + '"]')
      await expect(stage).toBeVisible()
      await expect(page.locator('[data-wheel-rim]')).toHaveCount(0)
      await assertNoHorizontalOverflow(page)
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const contact = async () => {
        await page
          .locator('input[type=tel]')
          .fill('+7916' + (scratch ? '831' : '832') + String(width).padStart(4, '0'))
        await page.getByRole('checkbox').check()
      }
      const formFirst = !scratch || width >= 896
      const card = stage.locator('.scratch')
      if (scratch) {
        await expect(stage.getByRole('button')).toHaveCount(9)
        await assertZeroAxeViolations(page)
        if (formFirst) {
          // A tap before the form is filled in leads to the phone and marks nothing as wrong.
          await stage.getByRole('button').first().click()
          await expect(page.locator('input[type=tel]')).toBeFocused()
          await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0)
          await expect(card).not.toHaveClass(/armed/)
        }
      }
      if (formFirst) await contact()
      const spin = page.waitForResponse((r) => r.url().endsWith('/' + slug + '/spin'))
      if (scratch) await stage.getByRole('button').first().click()
      else await button('Открыть конверт').click()
      if (scratch) {
        await expect(page.getByRole('heading', { name: 'Найдите три одинаковых' })).toBeVisible()
        // Every gift the card may show is there once, except the drawn one: three fields.
        const shown = await card.locator('.gift-amount').allInnerTexts()
        const counts = [...new Set(shown)].map((name) => shown.filter((x) => x === name).length)
        expect(counts.filter((n) => n === 3)).toHaveLength(1)
        expect(counts.filter((n) => n !== 3).every((n) => n === 1)).toBe(true)
        const drawn = shown.find((name) => shown.filter((x) => x === name).length === 3)!
        // The mouse or the finger rubs the fields; the third match opens the rest.
        const box = (await stage.locator('.fields').boundingBox())!
        for (const row of [0.1, 0.25, 0.43, 0.58, 0.77, 0.92]) {
          if (!(await stage.locator('.armed').count())) break
          await page.mouse.move(box.x + 4, box.y + box.height * row)
          await page.mouse.down()
          await page.mouse.move(box.x + box.width - 4, box.y + box.height * row, { steps: 12 })
          await page.mouse.up()
        }
        await expect(card).toHaveClass(/matched/)
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(drawn)
        await expect(
          button(formFirst ? 'Получить сертификат' : 'Забрать этот подарок')
        ).toBeVisible()
        const prize = page.getByRole('heading', { level: 1 })
        const first = await prize.innerText()
        await page.reload({ waitUntil: 'networkidle' })
        await expect(prize).toHaveText(first)
        await button('Взять ещё одну карту').click()
        await button('Открыть всё сразу').click()
        const options = page.locator('.prize-option')
        await expect(options.first()).toContainText(first)
        await expect(button('Забрать подарок')).toBeDisabled()
        await options.last().click()
        await button('Забрать подарок').click()
        await contact()
        await button('Получить сертификат').click()
      }
      const result = await spin
      expect(result.ok()).toBe(true)
      const article = page.getByRole('article')
      await expect(article).toContainText('REME-')
      const code = (await article.innerText()).match(/REME-[A-Z0-9]+/)![0]
      await page.reload()
      await expect(article).toContainText(code)
      await expect(stage).toHaveCount(0)
      expect(await page.pageErrors()).toEqual([])
    } finally {
      await page.request.post(endpoint + '/end', { headers })
    }
  }
})

test('republishing during the scratch card cancels the old hold and unlocks the next draw', async ({
  page,
  baseURL,
}, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local campaigns only')
  const headers = { origin: baseURL! }
  const api = page.request
  expect((await signIn(api, baseURL!)).ok()).toBe(true)
  const slug =
    'reveal-' + page.viewportSize()!.width + '-' + info.repeatEachIndex + '-' + info.retry
  const created = await api.post('/api/admin/campaigns', {
    headers,
    data: { slug, mechanic: 'scratch' },
  })
  const { campaign } = await created.json()
  const endpoint = '/api/admin/campaigns/' + campaign.id
  async function publish(mechanic: 'scratch' | 'wheel') {
    const { editor } = (await (await api.get(endpoint)).json()).campaign
    editor.appearance.headline += '!'
    Object.assign(editor.appearance, {
      mechanic,
      giftMethod: 'messengers',
      pageLayout: 'spin_first',
      ctaLabel: 'Открыть подарок',
    })
    const patch = await api.patch(endpoint, { headers, data: editor })
    expect(patch.ok()).toBe(true)
    const { editRevision } = (await patch.json()).campaign.editor
    expect((await api.post(endpoint + '/publish', { headers, data: { editRevision } })).ok()).toBe(
      true
    )
  }
  try {
    await publish('scratch')
    await page.goto('/c/' + slug, { waitUntil: 'networkidle' })
    const open = page.getByRole('button', { name: 'Открыть подарок', exact: true })
    for (const next of ['scratch', 'wheel'] as const) {
      await open.click()
      await page.getByRole('button', { name: 'Открыть всё сразу' }).click()
      await expect(page.locator('.campaign-ticket')).toBeVisible()
      await publish(next)
      await page.evaluate(() => window.dispatchEvent(new Event('focus')))
      await expect(page.locator('.campaign-ticket')).toHaveCount(0)
      await expect(page.locator('.scratch-field.open')).toHaveCount(0)
      await expect(open).toBeEnabled()
    }
    await expect(page.locator('[data-wheel-rim]')).toBeVisible()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open.click()
    await expect(page.getByRole('button', { name: 'Продолжить в Telegram' })).toBeVisible()
  } finally {
    await api.post(endpoint + '/end', { headers })
  }
})

test('the opened envelope clears the gift action and hides its seal on short phones', async ({
  page,
  baseURL,
}, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local campaigns only')
  const headers = { origin: baseURL! }
  const api = page.request
  expect((await signIn(api, baseURL!)).ok()).toBe(true)
  const slug = 'seal-' + page.viewportSize()!.width + '-' + info.repeatEachIndex + '-' + info.retry
  const endpoint = await publishPaperCampaign(api, headers, slug, 'envelope', 'spin_first')
  try {
    await page.emulateMedia({
      reducedMotion: page.viewportSize()!.width === 1440 ? 'reduce' : 'no-preference',
    })
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto('/c/' + slug, { waitUntil: 'networkidle' })
    const paper = page.locator('[data-mechanic="envelope"] .paper')
    const seal = paper.locator('.seal')
    await expect(seal).toBeVisible()
    await page.getByRole('button', { name: 'Открыть конверт' }).click()
    const keep = page.getByRole('button', { name: 'Забрать этот подарок' })
    await expect(keep).toBeEnabled()
    await expect(seal).toBeHidden()
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 360, height: 640 },
    ]) {
      await page.setViewportSize(viewport)
      await expect
        .poll(async () => {
          const box = (await page.locator('.gift-face').boundingBox())!
          return (await keep.boundingBox())!.y - (box.y + box.height)
        })
        .toBeGreaterThan(0)
    }
  } finally {
    await api.post(endpoint + '/end', { headers })
  }
})

test('the open envelope never takes the claim tap, and the scratch card works by keyboard alone', async ({
  page,
  baseURL,
}, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local campaigns only')
  test.slow()
  const headers = { origin: baseURL! }
  const api = page.request
  expect((await signIn(api, baseURL!)).ok()).toBe(true)
  const width = page.viewportSize()!.width
  const tag = width + '-' + info.repeatEachIndex + '-' + info.retry
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.setViewportSize({ width: 390, height: 844 })

  // F-01: without a second attempt the ticket replaces the open envelope.
  const envelope = await publishPaperCampaign(
    api,
    headers,
    'claim-' + tag,
    'envelope',
    'spin_first',
    false
  )
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/c/claim-' + tag, { waitUntil: 'networkidle' })
    await button('Открыть конверт').click()
    const submit = button('Получить сертификат')
    await expect(submit).toBeVisible()
    await expect(page.locator('[data-mechanic="envelope"] .seal')).toBeHidden()
    await page.locator('input[type=tel]').fill('+7916834' + String(width).padStart(4, '0'))
    await page.getByRole('checkbox').check()
    await expect
      .poll(() =>
        submit.evaluate((el) => {
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          return !!hit && el.contains(hit)
        })
      )
      .toBe(true)
    await submit.click()
    await expect(page.getByRole('article')).toContainText('REME-')
  } finally {
    await api.post(envelope + '/end', { headers })
  }

  // F-07: a keyboard-only draw. Focus never falls off the page, and each attempt has its own card.
  const card = await publishPaperCampaign(api, headers, 'keys-' + tag, 'scratch', 'spin_first')
  try {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/c/keys-' + tag, { waitUntil: 'networkidle' })
    await button('Узнать подарок').focus()
    await page.keyboard.press('Enter')
    await expect(button('Открыть всё сразу')).toBeFocused()
    await button('Открыть поле 1').focus()
    // The text under the foil isn't the accessible name of an unopened button.
    await assertZeroAxeViolations(page)
    await expect(page.locator('.scratch-field.open')).toHaveCount(0)
    await page.keyboard.press('Enter')
    await expect(page.locator('.scratch-field').first()).toHaveClass(/open/)
    await expect(page.locator('.scratch-field.open')).toHaveCount(1)
    await button('Открыть всё сразу').focus()
    await page.keyboard.press('Enter')
    await expect(button('Забрать этот подарок')).toBeVisible()
    const first = await page.locator('.gift-face .gift-amount').innerText()
    await button('Взять ещё одну карту').click()
    await expect(page.locator('.scratch.armed')).toBeVisible()
    await expect(page.locator('.scratch-field.open')).toHaveCount(0)
    await button('Открыть всё сразу').click()
    await expect(page.locator('.prize-option').first()).toContainText(first)
  } finally {
    await api.post(card + '/end', { headers })
  }
})
