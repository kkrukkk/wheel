import { assertZeroAxeViolations, assertNoHorizontalOverflow } from './a11y'
import { expect, test } from '@playwright/test'
import sharp from 'sharp'
import { capture } from './capture'
import { ADMIN, RECEPTION } from './sign-in'
import { DAY_MS, mskDateStartMs } from '../../shared/domain/msk'

const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3123'

async function assertEditorScroll(page: import('@playwright/test').Page) {
  const settings = page.getByRole('region', { name: 'Настройки акции' })
  await settings.hover()
  await page.mouse.wheel(0, 800)
  await expect.poll(() => settings.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expect(page.getByRole('banner').first()).toBeInViewport({ ratio: 1 })
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
  ).toBeLessThanOrEqual(1)
  await settings.evaluate((el) => {
    el.scrollTop = 0
  })
}

test.describe('Staff Auth, RBAC, Reception Redemption & Admin Portal', () => {
  test('reception RBAC and redemption, admin login and constructor, leads, analytics and settings', async ({
    browser,
    request,
  }, testInfo) => {
    test.setTimeout(90_000)
    // This scenario needs its own visit for the funnel even when run on a fresh database.
    const headers = { origin: new URL(baseURL).origin }
    const journey = crypto.randomUUID()
    const opened = await request.post('/api/public/campaigns/bellarti-winter/events', {
      headers,
      data: { eventType: 'wheel_open', revision: 1, journey, deviceType: 'mobile' },
    })
    expect(opened.status()).toBe(204)
    const spinRes = await request.post('/api/public/campaigns/bellarti-winter/spin', {
      headers,
      data: {
        revision: 1,
        journey,
        idempotencyKey: `e2e-admin-flow-${testInfo.retry}-0001`,
        phone: `+7916555889${testInfo.retry}`,
        pdnConsent: true,
        attribution: {
          utmSource: 'newsletter_reme_'.repeat(8).slice(0, 120),
          deviceType: 'mobile',
        },
      },
    })
    expect(spinRes.status()).toBe(200)
    const spinData = (await spinRes.json()) as { entitlement: { code: string } }
    const realCode = spinData.entitlement.code
    const guestPhone = `+7 (916) 555-88-9${testInfo.retry}`
    expect(realCode).toMatch(/^REME-/)

    // -----------------------------------------------------------------------
    // PART A: Reception Sign-In, RBAC Enforcement, TEST-* Reject & Redemption
    // -----------------------------------------------------------------------
    const receptionCtx = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 900 },
    })
    const receptionPage = await receptionCtx.newPage()

    await receptionPage.goto('/admin/campaigns')
    // Unauthenticated must redirect to /admin/login
    await expect(receptionPage).toHaveURL(/\/admin\/login/)
    await assertZeroAxeViolations(receptionPage)
    await capture(receptionPage, 'staff-login')

    await receptionPage.getByRole('button', { name: 'Войти' }).click()
    await expect(receptionPage.locator('input[type="email"]')).toBeFocused()
    await expect(receptionPage.locator('input[type="email"]')).toHaveAccessibleDescription(
      'Введите рабочую почту.'
    )
    await expect(receptionPage.locator('input[type="password"]')).toHaveAttribute(
      'aria-invalid',
      'true'
    )

    await receptionPage.locator('input[type="email"]').fill(RECEPTION.email)
    await receptionPage.locator('input[type="password"]').fill(RECEPTION.password)
    await receptionPage.getByRole('button', { name: 'Войти' }).click()

    // Reception lands on /admin/redeem
    await expect(receptionPage).toHaveURL(/\/admin\/redeem/, { timeout: 15_000 })
    await assertZeroAxeViolations(receptionPage)
    // The header signs out with one icon, without a staff menu.
    await expect(receptionPage.getByRole('button', { name: 'Выйти', exact: true })).toBeVisible()
    await expect(receptionPage.getByRole('button', { name: /Меню сотрудника/ })).toHaveCount(0)

    // Reception blocked from /admin/campaigns (RBAC)
    await receptionPage.goto('/admin/campaigns')
    await expect(receptionPage).toHaveURL(/\/admin\/redeem/)
    // Typing before hydration would be wiped when v-model mounts, so let the redirected page settle.
    await receptionPage.waitForLoadState('networkidle')

    // INV-10.3: TEST-* code is hard-rejected at /admin/redeem
    const lookupInput = receptionPage.locator('#redeem-lookup-input')
    await lookupInput.fill('TEST-9999')
    await lookupInput.press('Enter')
    await expect(receptionPage.getByText(/Тестовый код — погашение запрещено/i)).toBeVisible()

    // Look up the real issued certificate and redeem atomically (AT-14)
    await lookupInput.fill(realCode)
    await lookupInput.press('Enter')
    await expect(receptionPage.getByText(guestPhone, { exact: true })).toBeVisible()
    await lookupInput.fill('TEST-9999')
    await expect(receptionPage.getByRole('button', { name: /Погасить подарок/i })).toHaveCount(0)
    await expect(receptionPage.getByText(/Тестовый код — погашение запрещено/i)).toBeVisible()
    await lookupInput.fill(realCode)
    await expect(receptionPage.getByText(guestPhone, { exact: true })).toBeVisible()
    await capture(receptionPage, 'reception')
    await receptionPage.setViewportSize({ width: 360, height: 640 })
    // Two steps in the card itself: Escape steps back to the button, a second press confirms.
    const redeemButton = receptionPage.getByRole('button', { name: /Погасить подарок/i })
    await redeemButton.click()
    const confirmGroup = receptionPage.getByRole('group', { name: /^Погасить .+ по коду …/ })
    await expect(confirmGroup).toBeFocused()
    await expect(confirmGroup).toContainText(realCode.slice(-4))
    await receptionPage.keyboard.press('Escape')
    await expect(redeemButton).toBeFocused()
    await redeemButton.click()
    const confirmRedemption = confirmGroup.getByRole('button', {
      name: 'Подтвердить погашение',
      exact: true,
    })
    await confirmRedemption.scrollIntoViewIfNeeded()
    await expect(confirmRedemption).toBeInViewport({ ratio: 1 })
    await capture(receptionPage, 'reception-confirm-360')
    await confirmGroup.getByLabel(/Заметка для коллег/).selectOption('Условия проверены')
    await assertZeroAxeViolations(receptionPage)
    await confirmRedemption.click()

    // The card stays in place, announces its new status and takes focus.
    await expect(receptionPage.getByRole('status').filter({ hasText: /Погашен/ })).toBeVisible({
      timeout: 10_000,
    })
    await expect(receptionPage.locator('h3[id^="redeem-card-"]').first()).toBeFocused()
    await receptionPage.getByRole('button', { name: 'Следующий гость' }).click()
    await expect(lookupInput).toHaveValue('')
    await expect(lookupInput).toBeFocused()
    await receptionCtx.close()

    // -----------------------------------------------------------------------
    // PART B: Admin sign-in, constructor, leads, exports, analytics and settings.
    // -----------------------------------------------------------------------
    const adminCtx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } })
    const adminPage = await adminCtx.newPage()

    // Typing before hydration would be wiped when v-model mounts (seen as an empty email).
    await adminPage.goto('/admin/login', { waitUntil: 'networkidle' })
    await adminPage.locator('input[type="email"]').fill(ADMIN.email)
    await adminPage.locator('input[type="password"]').fill(ADMIN.password)

    await adminPage.getByRole('button', { name: 'Войти' }).click()

    // 1. The day opens first, then the campaign list
    await expect(adminPage).toHaveURL(/\/admin\/today$/, { timeout: 15_000 })
    await adminPage.getByRole('link', { name: 'Акции', exact: true }).click()
    await expect(adminPage).toHaveURL(/\/admin\/campaigns$/)
    const campaignRow = adminPage
      .locator('[data-campaign-row]')
      .filter({ hasText: /BELLARTI «Белая коза»/i })
    await expect(campaignRow).toBeVisible()
    await expect(campaignRow.locator('span.rounded-full.ring-inset')).toHaveCount(0)
    await assertNoHorizontalOverflow(adminPage)
    await assertZeroAxeViolations(adminPage)
    const dismissToast = adminPage.getByRole('button', { name: 'Скрыть уведомление' })
    if (await dismissToast.isVisible()) await dismissToast.click()
    await capture(adminPage, 'campaigns')
    await adminPage.setViewportSize({ width: 390, height: 844 })
    await capture(adminPage, 'campaigns-mobile-390')
    await assertNoHorizontalOverflow(adminPage)
    await adminPage.setViewportSize({ width: 1440, height: 900 })

    // 2. Constructor + Zero-DB Test Spin (verify 0 new DB leads created!)
    const leadsBeforeTestSpin = (
      await (
        await adminCtx.request.post('/api/admin/leads', { headers: { origin: baseURL }, data: {} })
      ).json()
    ).total as number
    await adminPage.emulateMedia({ reducedMotion: 'reduce' })
    await campaignRow.getByRole('link', { name: 'Настроить', exact: true }).click()
    await expect(adminPage).toHaveURL(/\/admin\/campaigns\/.+\/edit/, { timeout: 15_000 })
    await expect(adminPage.getByRole('button', { name: /Тестовый розыгрыш/i })).toBeVisible()
    await capture(adminPage, 'constructor')
    await adminPage.getByRole('tab', { name: /^Подарки/ }).click()
    const weight = adminPage.getByLabel(/^Вес подарка/).first()
    const original = await weight.inputValue()
    await weight.fill('9999')
    await expect(
      adminPage.getByRole('button', { name: 'Сохранить черновик', exact: true })
    ).toBeEnabled()
    await weight.fill(original)
    await expect(adminPage.getByRole('button', { name: 'Сохранено', exact: true })).toHaveAttribute(
      'aria-disabled',
      'true'
    )
    await adminPage.setViewportSize({ width: 360, height: 640 })
    await expect(adminPage.getByRole('main')).toBeVisible()
    // Nothing to save yet: on a phone the save icon says so and stays focusable without acting.
    await expect(
      adminPage.getByRole('button', { name: 'Изменения сохранены', exact: true })
    ).toHaveAttribute('aria-disabled', 'true')
    await adminPage.getByRole('tab', { name: 'Акция' }).click()
    await adminPage.getByLabel('Заголовок страницы').fill('Заголовок в черновике')
    const saveDraft = adminPage.getByRole('button', { name: 'Сохранить черновик', exact: true })
    await expect(saveDraft).toBeVisible()
    await assertEditorScroll(adminPage)
    const headline = adminPage.getByLabel('Заголовок страницы')
    await headline.focus()
    await adminPage.keyboard.press('Control+s')
    await expect(adminPage.getByText('Черновик правок сохранён', { exact: true })).toBeVisible()
    await expect(headline).toBeFocused()
    await adminPage.reload({ waitUntil: 'networkidle' })
    await adminPage.getByRole('tab', { name: 'Акция' }).click()
    await expect(adminPage.getByLabel('Заголовок страницы')).toHaveValue('Заголовок в черновике')
    await assertNoHorizontalOverflow(adminPage)
    await capture(adminPage, 'constructor-mobile-draft-360')
    // Short tab labels keep every section in view at 360px.
    const resultTab = adminPage.getByRole('tab', { name: 'Проверка', exact: true })
    await resultTab.click()
    await expect(resultTab).toBeInViewport({ ratio: 1 })
    await adminPage.getByRole('tab', { name: /^Подарки/ }).click()
    await assertNoHorizontalOverflow(adminPage)
    await capture(adminPage, 'constructor-prizes-360')
    for (const [width, height, name] of [
      [390, 844, 'mobile-390'],
      [768, 1024, 'tablet-768'],
    ] as const) {
      await adminPage.setViewportSize({ width, height })
      await expect(adminPage.getByRole('heading', { level: 1 }).first()).toBeVisible()
      await assertNoHorizontalOverflow(adminPage)
      await adminPage.getByRole('tab', { name: /^(Предпросмотр|Превью)$/ }).click()
      // A phone previews at its own width; the width switch appears from 640px.
      if (width >= 640)
        await adminPage.getByRole('button', { name: 'Смартфон', exact: true }).click()
      const preview = adminPage.locator('.device-screen')
      await expect(preview).toBeInViewport({ ratio: 0.99 })
      expect(await preview.evaluate((el) => [el.clientWidth, el.clientHeight])).toEqual([390, 844])
      const bounds = await adminPage.locator('[data-surface="campaign"]').boundingBox()
      expect(bounds?.x).toBeGreaterThanOrEqual(0)
      expect((bounds?.x ?? 0) + (bounds?.width ?? Infinity)).toBeLessThanOrEqual(width)
      await capture(adminPage, 'constructor-' + name)
      await adminPage.getByRole('tab', { name: /^(Предпросмотр|Превью)$/ }).press('ArrowLeft')
      await expect(adminPage.getByRole('tab', { name: 'Настройки' })).toHaveAttribute(
        'aria-selected',
        'true'
      )
    }
    await adminPage.setViewportSize({ width: 1440, height: 900 })
    await adminPage.getByRole('button', { name: 'Десктоп' }).click()
    // The preview menu switches public screen states.
    const viewMenu = adminPage.getByRole('button', { name: 'Вид', exact: true })
    await viewMenu.click()
    await assertZeroAxeViolations(adminPage)
    const publish = adminPage.getByRole('button', { name: 'Опубликовать изменения', exact: true })
    const publishBox = await publish.boundingBox()
    expect(publishBox).not.toBeNull()
    await adminPage.mouse.click(
      publishBox!.x + publishBox!.width / 2,
      publishBox!.y + publishBox!.height / 2
    )
    await expect(adminPage.getByRole('menu')).toHaveCount(0)
    await expect(adminPage.getByRole('dialog')).toHaveCount(0)
    await expect(viewMenu).toBeFocused()
    await viewMenu.click()
    await expect(adminPage.getByRole('menuitemcheckbox')).toHaveCount(0)
    await adminPage.keyboard.press('Escape')
    await expect(viewMenu).toBeFocused()
    await adminPage.getByRole('tab', { name: /^Подарки/ }).click()
    await weight.fill(String(Number(original) + 1))
    await expect(saveDraft).toBeEnabled()
    await adminPage
      .getByRole('button', { name: /Настроить подарок/ })
      .first()
      .press('Enter')
    const backToSectors = adminPage.getByRole('button', { name: 'Все подарки' })
    await expect(backToSectors).toBeVisible()
    await adminPage.getByRole('button', { name: /Расширенные настройки подарка/ }).click()
    await adminPage.setViewportSize({ width: 1900, height: 533 })
    await assertEditorScroll(adminPage)
    await capture(adminPage, 'constructor-short-desktop')
    await adminPage.setViewportSize({ width: 1440, height: 900 })
    let finishUpload!: () => void
    const pendingUpload = new Promise<void>((resolve) => {
      finishUpload = resolve
    })
    await adminPage.route(
      '**/api/admin/media',
      async (route) => {
        await pendingUpload
        await route.continue()
      },
      { times: 1 }
    )
    await adminPage.getByLabel('Загрузить иконку').setInputFiles({
      name: 'prize-icon.png',
      mimeType: 'image/png',
      buffer: await sharp({
        create: { width: 24, height: 24, channels: 3, background: '#5a5037' },
      })
        .png()
        .toBuffer(),
    })
    try {
      await expect(publish).toBeDisabled()
      await expect(saveDraft).toBeDisabled()
    } finally {
      finishUpload()
    }
    await expect(adminPage.getByRole('button', { name: 'Убрать иконку' })).toBeVisible()
    await expect(adminPage.locator('[data-wheel-rim] img[src^="/uploads/"]')).toHaveCount(1)
    await backToSectors.click()
    await weight.fill(original)
    await adminPage.getByRole('button', { name: 'Сохранить черновик', exact: true }).click()
    await expect(adminPage.getByText('Черновик правок сохранён', { exact: true })).toBeVisible()

    // Check both messages at full contrast, then verify manual and automatic dismissal
    // before scanning the preview. A fading toast changes contrast during axe's scan.
    const uploaded = adminPage.getByRole('status').filter({ hasText: 'Изображение загружено' })
    await expect(uploaded).toBeVisible()
    await assertZeroAxeViolations(adminPage)
    await uploaded
      .getByRole('button', { name: 'Скрыть уведомление «Изображение загружено»', exact: true })
      .click()
    await expect(uploaded).toHaveCount(0)
    await expect(adminPage.getByText('Черновик правок сохранён', { exact: true })).toHaveCount(0)

    // The constructor keeps the only h1, and the keyboard can step over the interactive preview.
    await expect(adminPage.getByRole('heading', { level: 1 })).toHaveCount(1)
    await adminPage.getByRole('link', { name: 'К настройкам акции' }).focus()
    await adminPage.keyboard.press('Enter')
    await adminPage.keyboard.press('Tab')
    await expect(
      adminPage
        .getByRole('tablist', { name: 'Разделы конструктора' })
        .getByRole('tab', { selected: true })
    ).toBeFocused()

    // Switching preview states during a spin must release the wheel when it is shown again.
    const testSpin = adminPage.getByRole('button', { name: /Тестовый розыгрыш/i })
    const preview = adminPage.locator('[data-surface="campaign"]')
    await adminPage.emulateMedia({ reducedMotion: 'no-preference' })
    await testSpin.click()
    await expect(preview.getByText('Тестовая прокрутка колеса…')).toBeAttached()
    await expect(preview.locator('input[type="tel"]')).toBeDisabled()
    await viewMenu.click()
    await adminPage.getByRole('menuitemradio', { name: 'Пауза' }).click()
    await expect(preview.getByRole('heading', { name: /Акция на паузе/ })).toBeVisible()
    await adminPage.getByRole('button', { name: 'Вид: Пауза' }).click()
    await adminPage.getByRole('menuitemradio', { name: 'Старт', exact: true }).click()
    await expect(preview.getByRole('button', { name: 'Крутить колесо' })).toBeEnabled()

    await adminPage.getByRole('tab', { name: 'Предложение' }).click()
    await expect(preview.locator('[data-contact-form]')).toBeVisible()
    await expect(preview.getByLabel('Колесо подарков')).toBeVisible()
    const layout = adminPage.getByLabel('Первый экран', { exact: true })
    await layout.getByRole('button', { name: /Сначала колесо/ }).click()
    // A wide page keeps the form beside the wheel; the wheel opens the page on a phone.
    await expect(preview.locator('input[type=tel]')).toBeVisible()
    await adminPage.getByRole('button', { name: 'Смартфон', exact: true }).click()
    await expect(preview.locator('input[type=tel]')).toBeHidden()
    await expect(preview.getByRole('button', { name: 'Крутить колесо' })).toBeVisible()
    await adminPage.emulateMedia({ reducedMotion: 'reduce' })
    const calls: string[] = []
    adminPage.on('request', (r) => {
      if (r.url().includes('/api/public/') && r.method() === 'POST') calls.push(r.url())
    })
    const extra = adminPage.getByRole('switch', { name: /Вторая попытка/ })
    await extra.click()
    await preview.getByRole('button', { name: 'Крутить колесо' }).click()
    await expect(preview.getByRole('button', { name: 'Забрать этот подарок' })).toBeVisible()
    const prize = preview.getByRole('heading', { level: 2 })
    const firstPrize = await prize.innerText()
    await capture(adminPage, 'constructor-choice')
    await preview.getByRole('button', { name: 'Крутить ещё раз' }).click()
    const options = preview.locator('.prize-option')
    await expect(options.first()).toContainText(firstPrize)
    await expect(preview.getByRole('button', { name: 'Забрать подарок' })).toBeDisabled()
    const secondPrize = await options.last().locator('.gift-amount').innerText()
    await options.last().click()
    await preview.getByRole('button', { name: 'Забрать подарок' }).click()
    await preview.getByRole('button', { name: 'Получить сертификат' }).click()
    await expect(preview.getByRole('article')).toContainText('TEST-0000')
    await expect(preview.getByRole('article')).toContainText(secondPrize)
    const sampleAction = preview.locator('.certificate-field').getByRole('button')
    await expect(sampleAction).toHaveCount(1)
    await expect(sampleAction).toHaveAccessibleName('Копировать')
    await expect(preview.getByRole('link', { name: 'Позвонить в клинику' })).toHaveAttribute(
      'href',
      /^tel:\+7\d{10}$/
    )
    expect(calls).toEqual([])
    await adminPage.getByRole('button', { name: 'Сбросить тест' }).click()
    await extra.click()
    await adminPage.emulateMedia({ reducedMotion: 'no-preference' })
    await viewMenu.click()
    await adminPage.getByRole('menuitemradio', { name: 'Контактная форма' }).click()
    await expect(preview.locator('input[type=tel]')).toBeVisible()
    // A guest reaches the claim form only after the draw, so the preview shows a won gift above it.
    await expect(preview.getByText('Ваш подарок', { exact: true })).toBeVisible()
    await layout.getByRole('button', { name: /Сначала форма/ }).click()
    await expect(preview.getByText(/Сертификат действует/)).toHaveCount(0)
    await expect(preview.getByRole('heading', { level: 2 })).toBeVisible()
    await assertZeroAxeViolations(adminPage)
    await adminPage.getByRole('button', { name: 'Десктоп' }).click()
    await capture(adminPage, 'constructor-form-first-desktop')
    await adminPage.getByRole('button', { name: 'Смартфон', exact: true }).click()
    await expect(preview.locator('[data-contact-form]')).toBeVisible()
    await expect(preview.getByLabel('Колесо подарков')).toBeVisible()
    await capture(adminPage, 'constructor-form-first-390')
    await expect(adminPage.getByText(/(?:360 × 640|390 × 844|^1:1$|^Все акции$)/)).toHaveCount(0)
    await expect(adminPage.getByRole('link', { name: 'Назад к акциям' })).toHaveAttribute(
      'href',
      '/admin/campaigns'
    )
    await expect(
      adminPage.getByRole('group', { name: 'Устройство предпросмотра' }).getByRole('button')
    ).toHaveCount(2)
    await expect(preview.locator('[data-contact-form]')).toBeVisible()
    const consent = preview.locator('.campaign-consent > span')
    await expect(consent.getByRole('link')).toHaveCount(1)
    await expect(consent.getByRole('link', { name: /обработку данных/ })).toBeVisible()
    await expect(
      preview.getByText(/Имеются противопоказания|Подарки и условия|^Политика/)
    ).toHaveCount(0)
    expect(await consent.evaluate((el) => el.clientHeight)).toBeLessThanOrEqual(48)
    await adminPage.getByRole('tab', { name: 'Оформление' }).click()
    await adminPage.getByRole('button', { name: 'Обсидиан и шампань' }).click()
    await expect(preview).toHaveAttribute('data-preset', 'mineral-fig')
    const header = preview.locator('header')
    const panel = preview.locator('[data-contact-form]')
    await adminPage.getByRole('region', { name: 'Фон страницы' }).getByRole('button').nth(1).click()
    await expect(panel).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await expect(header).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await assertZeroAxeViolations(adminPage)
    await capture(adminPage, 'constructor-form-first-dark-390')
    await adminPage.getByRole('button', { name: 'Десктоп' }).click()
    await assertZeroAxeViolations(adminPage)
    await capture(adminPage, 'constructor-form-first-dark-desktop')
    await adminPage.getByRole('button', { name: /Новогодняя хвоя/ }).click()
    await expect(preview).toHaveAttribute('data-preset', 'new-year-fir')
    await expect(preview.locator('header')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await assertZeroAxeViolations(adminPage)
    await capture(adminPage, 'constructor-new-year')
    await adminPage.getByRole('button', { name: 'Графит и золото' }).click()
    await adminPage.emulateMedia({ reducedMotion: 'reduce' })
    await testSpin.click()
    await expect(adminPage.locator('text=TEST-0000').first()).toBeVisible({ timeout: 10_000 })
    await expect(preview.getByRole('article').getByRole('heading', { level: 2 })).toBeVisible()
    await expect(preview.getByText(/Тестовый режим:|Вернуться к колесу/)).toHaveCount(0)
    await expect(adminPage.getByRole('button', { name: 'Сбросить тест' })).toBeVisible()
    await capture(adminPage, 'constructor-test')
    const leadsAfterTestSpin = (
      await (
        await adminCtx.request.post('/api/admin/leads', { headers: { origin: baseURL }, data: {} })
      ).json()
    ).total as number
    expect(leadsAfterTestSpin).toBe(leadsBeforeTestSpin)

    // 3. Leads list + real CSV/XLSX formula-safe exports + Lead detail + UNREDEEM
    await adminPage.goto('/admin/leads')
    await expect(adminPage.getByRole('link', { name: guestPhone }).first()).toBeVisible({
      timeout: 10_000,
    })
    await assertZeroAxeViolations(adminPage)

    // A fast export must use the text on screen, even before the table debounce fires.
    const searchBox = adminPage.getByRole('searchbox', { name: /Поиск по имени/ })
    await adminPage.getByText('Выгрузить заявки для бухгалтерии', { exact: true }).click()
    const exportButton = adminPage.getByRole('button', { name: 'Экспорт CSV' })
    await expect(exportButton).toBeVisible()
    await searchBox.fill(realCode)
    const [filteredCsv, file] = await Promise.all([
      adminPage.waitForRequest('**/api/admin/leads/export.csv'),
      adminPage.waitForEvent('download'),
      exportButton.click(),
    ])
    expect(filteredCsv.postDataJSON().search).toBe(realCode)
    expect(await file.failure()).toBeNull()
    await searchBox.clear()

    const csvRes = await adminCtx.request.post('/api/admin/leads/export.csv', {
      headers: { origin: baseURL },
      data: {},
    })
    await capture(adminPage, 'leads')
    expect(csvRes.status()).toBe(200)
    expect(csvRes.headers()['content-type']).toContain('text/csv')
    const csvText = await csvRes.text()
    expect(csvText).toContain(realCode)

    const xlsxRes = await adminCtx.request.post('/api/admin/leads/export.xlsx', {
      headers: { origin: baseURL },
      data: {},
    })
    expect(xlsxRes.status()).toBe(200)
    expect(xlsxRes.headers()['content-type']).toContain('spreadsheetml')

    // A transient failure is not a missing lead. The retry opens the same record.
    await adminPage.route('**/api/admin/leads/*', (route) => route.fulfill({ status: 400 }), {
      times: 1,
    })
    await adminPage.getByRole('link', { name: guestPhone }).first().click()
    await expect(adminPage).toHaveURL(/\/admin\/leads\/.+/)
    await expect(
      adminPage.getByRole('heading', { name: 'Не удалось загрузить заявку' })
    ).toBeVisible()
    await adminPage.getByRole('button', { name: 'Повторить', exact: true }).click()
    // The number in the card dials the guest.
    await expect(adminPage.getByRole('link', { name: guestPhone, exact: true })).toHaveAttribute(
      'href',
      'tel:+' + guestPhone.replace(/\D/g, ''),
      { timeout: 10_000 }
    )
    await expect(adminPage.getByText(realCode).first()).toBeVisible()
    await assertZeroAxeViolations(adminPage)
    await capture(adminPage, 'lead-detail')
    for (const [width, height] of [
      [360, 640],
      [1024, 768],
    ] as const) {
      await adminPage.setViewportSize({ width, height })
      await assertNoHorizontalOverflow(adminPage)
    }
    await adminPage.setViewportSize({ width: 1440, height: 900 })
    await adminPage.getByRole('button', { name: /согласия/i }).click()
    const proof = adminPage.getByRole('dialog', { name: /Подтверждение согласия/ })
    // The page asks only the PDn consent; no reminder consent is shown as given or refused.
    await expect(proof.getByText(/Согласие на обработку ПДн/)).toBeVisible()
    await expect(proof.getByText(/звонок о подарке/)).toHaveCount(0)
    await adminPage.emulateMedia({ media: 'print' })
    await expect(proof.getByText(/Согласие на обработку ПДн/)).toBeVisible()
    await expect(adminPage.getByRole('link', { name: guestPhone, exact: true })).toBeHidden()
    await expect(proof.getByRole('button', { name: 'Печать / PDF' })).toBeHidden()
    await adminPage.emulateMedia({ media: 'screen' })
    await proof.getByRole('button', { name: 'Закрыть', exact: true }).click()

    // Follow-up and certificate actions must refresh the current lead without losing its identity.
    await adminPage.getByLabel('Этап работы').selectOption('WON')
    await adminPage.getByLabel('Отметка администратора').selectOption('Договорились о записи')
    await adminPage.getByRole('button', { name: 'Сохранить изменения', exact: true }).click()
    await expect(adminPage.getByText(/· Договорились о записи/)).toBeVisible()
    await expect(adminPage.getByLabel('Этап работы')).toHaveValue('WON')
    await expect(adminPage.getByLabel('Отметка администратора')).toHaveValue('')

    const dialog = adminPage.getByRole('dialog')
    const eraseLead = adminPage.getByRole('button', { name: 'Удалить персональные данные' })
    await eraseLead.click()
    await expect(dialog).toHaveAccessibleDescription(new RegExp(realCode))
    await expect(dialog.getByText('Действующих сертификатов нет.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Отмена' }).click()
    await expect(eraseLead).toBeFocused()
    const undo = adminPage.getByRole('button', { name: 'Отменить погашение', exact: true })
    await undo.click()
    await expect(dialog.getByText(realCode)).toBeVisible()
    await dialog.getByLabel('Причина отмены погашения').selectOption('Ошибка оператора')
    await dialog.getByRole('button', { name: 'Отменить погашение', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(adminPage.locator(':focus')).toHaveText('Действует')
    await eraseLead.click()
    await expect(dialog.getByText('Сертификат будет аннулирован.')).toBeVisible()
    await adminPage.keyboard.press('Escape')
    await expect(eraseLead).toBeFocused()
    await adminPage.getByRole('button', { name: 'Продлить срок', exact: true }).click()
    await dialog.getByLabel('Причина продления').selectOption('По просьбе гостя')
    await assertZeroAxeViolations(adminPage)
    await dialog.getByRole('button', { name: 'Продлить срок' }).click()
    await expect(dialog).toHaveCount(0)
    await adminPage.getByRole('button', { name: 'Погасить', exact: true }).click()
    await dialog.getByLabel('Заметка администратора').selectOption('Условия проверены')
    await dialog.getByRole('button', { name: 'Погасить', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(undo).toBeVisible()
    await expect(adminPage.locator(':focus')).toHaveText('Погашен')
    await expect(adminPage.getByText(realCode).first()).toBeVisible()

    await adminPage.getByRole('link', { name: 'Все заявки' }).click()
    await expect(adminPage.getByRole('link', { name: guestPhone }).first()).toBeFocused()

    // 4. Analytics
    await adminPage.goto('/admin/analytics')
    await expect(adminPage.getByRole('heading', { name: 'Аналитика' })).toBeVisible()
    await expect(adminPage.getByRole('heading', { name: 'Воронка участия' })).toBeVisible()
    await expect(adminPage.getByRole('heading', { name: 'Статусы сертификатов' })).toBeVisible()
    await assertZeroAxeViolations(adminPage)
    const bySource = adminPage.getByRole('table', { name: 'Сертификаты по источникам' })
    await expect(bySource.getByRole('columnheader', { name: 'Погашено' })).toBeVisible()
    await expect(bySource.getByRole('rowheader', { name: 'Другие' })).toBeVisible()
    await expect(bySource.getByText(/newsletter_reme_/)).toHaveCount(0)
    await capture(adminPage, 'analytics')
    await adminPage.getByRole('button', { name: 'Сводка для команды' }).click()
    const report = adminPage.getByRole('dialog', { name: 'Сводка для команды' })
    await expect(report).toContainText('По входам за период')
    await expect(report).toContainText('Выдано за период')
    await expect(report).not.toContainText(/REME-|\+7\s*\(|[\w.]+@/)
    await report.getByRole('button', { name: 'Копировать сводку' }).click()
    await expect(report.getByRole('button', { name: 'Скопировано' })).toBeVisible()
    await adminPage.keyboard.press('Escape')
    await expect(report).toHaveCount(0)
    const timeline = adminPage.getByRole('region', { name: 'Выдачи и погашения' })
    const day = timeline.getByRole('slider', { name: 'День операций' })
    await day.press('Home')
    await expect(day).toHaveValue('0')
    await day.press('ArrowRight')
    await expect(day).toHaveValue('1')
    await day.press('End')
    await expect(day).toHaveValue('29')
    await timeline.getByRole('link', { name: /^Погашено \d/ }).click()
    await expect(adminPage).toHaveURL(/\/admin\/leads\?/)
    const dates = new URL(adminPage.url()).searchParams
    expect(dates.get('dateBy')).toBe('redeemed')
    expect(dates.get('from')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(dates.get('to')).toBe(dates.get('from'))
    await expect(adminPage.getByRole('link', { name: guestPhone }).first()).toBeVisible()
    await expect(adminPage.getByLabel('Фильтр по статусу сертификата')).toBeDisabled()
    await adminPage.getByRole('button', { name: /^Период заявок/ }).click()
    const picker = adminPage.getByRole('dialog', { name: 'Период заявок' })
    await picker.getByLabel('С даты').fill('2026-12-02')
    await picker.getByLabel('По дату').fill('2026-12-01')
    await expect(picker.getByRole('button', { name: 'Применить' })).toBeDisabled()
    await picker.getByRole('button', { name: '7 дней' }).click()
    const nextList = adminPage.waitForRequest('**/api/admin/leads')
    await picker.getByRole('button', { name: 'Применить' }).click()
    const filters = (await nextList).postDataJSON()
    expect(filters.dateBy).toBe('redeemed')
    expect(mskDateStartMs(filters.to) - mskDateStartMs(filters.from)).toBe(6 * DAY_MS)
    await adminPage.getByText('Выгрузить заявки для бухгалтерии', { exact: true }).click()
    const [periodExport, exported] = await Promise.all([
      adminPage.waitForRequest('**/api/admin/leads/export.xlsx'),
      adminPage.waitForEvent('download'),
      adminPage.getByRole('button', { name: 'Экспорт XLSX' }).click(),
    ])
    expect(periodExport.postDataJSON()).toEqual(filters)
    expect(await exported.failure()).toBeNull()
    await adminPage.goBack()
    await expect(day).toBeVisible()
    await adminPage.setViewportSize({ width: 360, height: 640 })
    const reports: string[] = []
    adminPage.on('request', (req) => {
      if (req.url().includes('/api/admin/analytics/overview')) reports.push(req.url())
    })
    await adminPage.getByRole('combobox', { name: 'Период (МСК)' }).selectOption({ label: 'Даты' })
    await expect(adminPage.getByText('Укажите дату начала или окончания периода.')).toBeVisible()
    await expect(adminPage.getByLabel('С даты')).toBeVisible()
    await expect(adminPage.getByLabel('По дату')).toBeVisible()
    await assertNoHorizontalOverflow(adminPage)
    await capture(adminPage, 'analytics-mobile-360')
    await adminPage.getByLabel('С даты').fill('2026-11-01')
    await expect.poll(() => reports.length).toBe(1)
    await adminPage.getByLabel('По дату').fill('2026-10-31')
    await expect(adminPage.getByText(/Дата начала должна быть раньше/)).toBeVisible()
    await adminPage.getByLabel('По дату').fill('2026-11-30')
    await expect.poll(() => reports.length).toBe(2)
    expect(reports.every((url) => url.includes('from=2026-11-01'))).toBe(true)
    expect(reports[1]).toContain('to=2026-11-30')
    await adminPage.setViewportSize({ width: 1440, height: 900 })
    await expect(adminPage.getByRole('tab', { name: 'Даты', exact: true })).toHaveAttribute(
      'aria-selected',
      'true'
    )

    // 5. Settings (Integrations, Staff, Audit, 152-FZ)
    await adminPage.goto('/admin/settings')
    await expect(adminPage.getByRole('heading', { name: 'Настройки клиники' })).toBeVisible()
    await assertZeroAxeViolations(adminPage)
    await capture(adminPage, 'settings')

    await adminPage.getByRole('tab', { name: 'Сотрудники' }).click()
    await expect(adminPage.getByText(RECEPTION.email)).toBeVisible()

    await adminPage.getByRole('tab', { name: 'Журнал действий' }).click()
    await expect(
      adminPage.getByText('Погашение сертификата', { exact: true }).first()
    ).toBeVisible()
    await expect(adminPage.getByRole('tab', { name: 'Персональные данные' })).toBeVisible()
    await adminPage.setViewportSize({ width: 390, height: 844 })
    await assertNoHorizontalOverflow(adminPage)
    await assertZeroAxeViolations(adminPage)
    const tabTops = await adminPage
      .getByRole('tablist', { name: 'Разделы настроек' })
      .getByRole('tab')
      .evaluateAll((tabs) => tabs.map((el) => Math.round(el.getBoundingClientRect().top)))
    expect(Math.max(...tabTops) - Math.min(...tabTops)).toBeLessThanOrEqual(2)
    await expect(adminPage.getByRole('combobox', { name: 'Категория событий' })).toBeVisible()
    await expect(adminPage.getByRole('tablist', { name: 'Категория событий' })).toBeHidden()
    await capture(adminPage, 'audit-mobile-390')
    const filter = adminPage.waitForResponse(
      (r) =>
        r.url().endsWith('/api/admin/audit-logs') &&
        r.request().method() === 'POST' &&
        r.request().postDataJSON()?.search === 'REME-'
    )
    await adminPage.getByLabel('Поиск по журналу действий').fill('REME-')
    const filtered = await filter
    expect(filtered.ok()).toBe(true)
    expect(new URL(filtered.url()).search).toBe('')
    const invalid = await adminPage.request.post('/api/admin/audit-logs', {
      headers: { origin: new URL(adminPage.url()).origin },
      data: { limit: 12.5 },
    })
    expect(invalid.status()).toBe(400)
    const privacyTab = adminPage.getByRole('tab', { name: 'Данные', exact: true })
    await expect(privacyTab).toBeInViewport({ ratio: 0.99 })
    await privacyTab.click()
    await expect(privacyTab).toBeInViewport({ ratio: 0.99 })
    await expect(
      adminPage.getByRole('heading', { name: 'Удаление данных гостя по запросу' })
    ).toBeVisible()
    const phoneSearch = adminPage.getByLabel('Телефон гостя для поиска записей')
    await phoneSearch.fill(guestPhone)
    await adminPage.getByRole('button', { name: 'Найти записи' }).click()
    const eraseAction = adminPage.getByRole('button', { name: 'Удалить данные по номеру' })
    await expect(eraseAction).toBeVisible()
    await assertNoHorizontalOverflow(adminPage)
    await assertZeroAxeViolations(adminPage)
    await eraseAction.click()
    const eraseDialog = adminPage.getByRole('dialog', { name: 'Удалить данные гостя?' })
    await adminPage.setViewportSize({ width: 640, height: 360 })
    const details = eraseDialog.getByText('Действующих сертификатов нет.')
    await expect(eraseDialog.getByText(guestPhone, { exact: true })).toBeVisible()
    await details.scrollIntoViewIfNeeded()
    await expect(details).toBeInViewport({ ratio: 0.99 })
    await eraseDialog.getByRole('button', { name: 'Отмена' }).click()
    await expect(eraseAction).toBeFocused()
    const lookup = async () => {
      const response = await adminCtx.request.post('/api/admin/privacy/erase-preview', {
        headers,
        data: { phone: guestPhone },
      })
      expect(response.headers()['cache-control']).toContain('no-store')
      return (await response.json()) as { previewRevision: string; matches: unknown[] }
    }
    // The deletion scenario runs only on the disposable database created by globalSetup.
    if (!process.env.E2E_BASE_URL) {
      const snapshot = await lookup()
      const confirm = { phone: guestPhone, previewRevision: snapshot.previewRevision }
      for (const [data, status] of [
        [confirm, 400],
        [{ ...confirm, confirmVoidActive: false }, 400],
        [{ ...confirm, confirmVoidActive: true, previewRevision: '0'.repeat(64) }, 409],
      ] as const) {
        const rejected = await adminCtx.request.post('/api/admin/privacy/erase-by-phone', {
          headers,
          data,
        })
        expect(rejected.status()).toBe(status)
      }
      expect(await lookup()).toEqual(snapshot)
      await phoneSearch.fill('+79990000123')
      await expect(eraseAction).toHaveCount(0)
      await phoneSearch.fill(guestPhone)
      await adminPage.getByRole('button', { name: 'Найти записи' }).click()
      await eraseAction.click()
      await eraseDialog.getByRole('button', { name: 'Удалить безвозвратно' }).click()
      await expect(eraseDialog).toHaveCount(0)
      await expect(phoneSearch).toHaveValue('')
      expect((await lookup()).matches).toEqual([])
    }
    await adminPage.setViewportSize({ width: 1440, height: 900 })

    const otherTab = await adminCtx.newPage()
    await otherTab.goto('/admin/leads', { waitUntil: 'networkidle' })
    await adminPage.getByRole('button', { name: 'Выйти', exact: true }).click()
    await expect(otherTab).toHaveURL(/\/admin\/login/)
    await otherTab.close()
    await expect(adminPage).toHaveURL(/\/admin\/login/)
    await adminPage.waitForLoadState('networkidle')
    await adminPage.getByLabel('Рабочая почта').fill(ADMIN.email)
    await adminPage.locator('input[type="password"]').fill(ADMIN.password)
    await adminPage.getByRole('button', { name: 'Войти' }).click()
    await expect(adminPage).toHaveURL(/\/admin\/today$/)
    expect((await adminCtx.request.get('/api/admin/me')).ok()).toBe(true)

    await adminCtx.close()
  })
})
