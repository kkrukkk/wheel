import { assertZeroAxeViolations, assertNoHorizontalOverflow } from './a11y'
import { expect, test, type Request } from '@playwright/test'
import { capture } from './capture'
import { RECEPTION, signIn } from './sign-in'
import { letGo } from '../../app/utils/wheelTurn'

const baseURL = process.env.E2E_BASE_URL || 'http://127.0.0.1:3123'
/** Tells the turn to the drawn gift from the pull back, which runs while the server answers. */
const TURN_MS = letGo(0, 360, 60).duration

test.describe('Server-rendered contact form', () => {
  test.use({ javaScriptEnabled: false })
  test('does not submit personal data before hydration', async ({ page }) => {
    await page.goto('/c/bellarti-winter')
    const form = page.locator('form:has(input[name="phone"])')
    await expect(form).toHaveAttribute('method', 'post')
    await expect(form.locator('input[name=pdn]')).toBeDisabled()
    await expect(form.locator('button[type=submit]')).toBeDisabled()
    // The number can be typed early, but Enter has no button to press, so nothing is sent.
    const phone = form.locator('input[name=phone]')
    await phone.fill('89001234567')
    const sent = page.waitForRequest(() => true, { timeout: 700 })
    await phone.press('Enter')
    await expect(sent).rejects.toThrow('Timeout')
    await expect(phone).toHaveValue('89001234567')
  })
})

test.describe('Public Campaign, Cookie Gating, Recovery & Accessibility', () => {
  test('healthz, blocked signup, cookie pixel gating, full spin + cookie recovery + anti-repeat + WCAG AA', async ({
    page,
    browser,
    request,
  }, testInfo) => {
    // 1. Health check & blocked public registration
    const health = await request.get('/api/healthz')
    expect(health.status()).toBe(200)
    expect(await health.json()).toEqual({ ok: true })
    expect((await request.get('/design-gallery')).status()).toBe(404)

    // Fail-closed CSRF check: mutating POST without Origin/Referer is rejected in production (A14)
    const csrfBlocked = await request.post('/api/public/campaigns/bellarti-winter/spin', {
      data: {},
    })
    expect(csrfBlocked.status()).toBe(403)
    expect(await csrfBlocked.json()).toEqual({
      error: {
        code: 'CSRF_MISSING_ORIGIN',
        message: expect.any(String),
        requestId: csrfBlocked.headers()['x-request-id'],
      },
    })
    for (const headers of [{ referer: baseURL + '/admin' }, { origin: baseURL + '/admin' }]) {
      expect((await request.post('/api/admin/leads', { headers, data: {} })).status()).toBe(403)
    }

    const originHeader = { origin: new URL(baseURL).origin }
    const blockedSignup = await request.post('/api/auth/sign-up/email', {
      // The health check does not load the auth bundle. Allow its cold start on slow disks.
      timeout: 30_000,
      headers: originHeader,
      data: {
        email: 'blocked@example.com',
        password: 'VeryStrongPassword123!',
        name: 'Blocked User',
      },
    })
    expect(blockedSignup.status()).toBeGreaterThanOrEqual(400)
    expect(blockedSignup.status()).toBeLessThan(500)
    // Session details require the staff guard at /api/admin/me.
    expect((await request.get('/api/auth/get-session')).status()).toBe(403)
    for (const path of ['/api/auth/request-password-reset', '/api/auth/reset-password']) {
      const closed = await request.post(path, {
        headers: originHeader,
        data: { email: 'staff@example.com', newPassword: 'VeryStrongPassword123!', token: 'x' },
      })
      expect(closed.status(), path).toBe(403)
    }

    // 2. Verify public API never leaks weight/stock_cap/remaining_stock (INV-1.2)
    expect(await (await request.get('/api/public/active-slug')).json()).toEqual({
      activeCampaign: { slug: expect.any(String) },
    })
    const publicDto = await request.get('/api/public/campaigns/bellarti-winter')
    expect(publicDto.status()).toBe(200)
    const rawDtoText = await publicDto.text()
    expect(rawDtoText).not.toContain('stockCap')
    expect(rawDtoText).not.toContain('stock_cap')
    expect(rawDtoText).not.toContain('remaining_stock')
    expect(rawDtoText).not.toContain('"weight"')

    // A fresh visitor has no prior analytics consent.
    const blockedTrackers: string[] = []
    page.on('request', (req) => {
      const url = req.url()
      if (url.includes('mc.yandex.ru') || url.includes('top-fwz1.mail.ru')) {
        blockedTrackers.push(url)
      }
    })

    // 4. Landing page -> active campaign
    await page.goto('/?utm_source=clinic-site&email=guest%40example.test&token=private')
    await expect(page).toHaveURL(/\/c\/bellarti-winter\?utm_source=clinic-site$/)
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    await capture(page, 'start', testInfo.project.name)

    // 5. Open public campaign /c/bellarti-winter with reduced motion for snappy deterministic reveal
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const opened = page.waitForResponse(
      (response) =>
        response.url().endsWith('/bellarti-winter/events') &&
        response.request().postDataJSON()?.eventType === 'wheel_open'
    )
    await page.goto(
      `/c/bellarti-winter?utm_source=e2e_test&utm_medium=banner&utm_content=${'a'.repeat(140)}`
    )
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect((await opened).ok()).toBe(true)
    await assertNoHorizontalOverflow(page)

    expect(blockedTrackers).toEqual([])
    await expect(page.locator('footer')).toHaveCount(0)
    await expect(page.getByText(/Размер сектора не определяет/)).toHaveCount(0)
    await expect(page.locator('.campaign-header')).not.toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)'
    )
    await expect(
      page.getByRole('button', { name: /Только необходимые|Все подарки и условия|Призы и правила/ })
    ).toHaveCount(0)
    await assertZeroAxeViolations(page)
    await capture(page, 'campaign', testInfo.project.name)

    const contactForm = page.locator('[data-contact-form]')
    const phoneInput = contactForm.locator('input[type="tel"]')
    const spinBtn = contactForm.getByRole('button', { name: 'Крутить колесо' })
    await expect(spinBtn.locator('svg')).toHaveCount(0)
    const wheel = page.getByRole('region', { name: 'Колесо подарков' })
    const pdnCheckbox = contactForm.getByRole('checkbox', {
      name: /согласие на обработку данных/,
    })
    const viewport = page.viewportSize()!
    await expect(contactForm).toHaveCSS('border-top-width', '0px')
    if (testInfo.project.name === 'desktop-1440') {
      for (const [width, height] of [
        [768, 1024],
        [1280, 800],
      ] as const) {
        await page.setViewportSize({ width, height })
        await assertNoHorizontalOverflow(page)
        await expect(spinBtn).toBeInViewport({ ratio: 1 })
        await expect(wheel).toBeInViewport({ ratio: 1 })
        await capture(page, 'campaign', `${width}x${height}`)
      }
      await page.setViewportSize(viewport)
      await expect
        .poll(() =>
          page.evaluate(() => {
            const form = document.querySelector('[data-contact-form]')!.getBoundingClientRect()
            const wheel = document
              .querySelector('[aria-label="Колесо подарков"]')!
              .getBoundingClientRect()
            return Math.abs(form.top + form.height / 2 - wheel.top - wheel.height / 2)
          })
        )
        .toBeLessThanOrEqual(1)
    }
    await expect(contactForm).toBeVisible()
    await expect(wheel).toBeVisible()
    await expect(phoneInput).not.toBeFocused()
    await expect(page.getByRole('button', { name: 'Об акции' })).toHaveCount(0)
    await assertZeroAxeViolations(page)
    // A compact funnel: the field's name is its placeholder, the label is for screen readers.
    await expect(phoneInput).toHaveAttribute(
      'placeholder',
      await phoneInput.evaluate((el) => (el as HTMLInputElement).labels![0]!.textContent!.trim())
    )
    await expect(spinBtn).toBeInViewport({ ratio: 1 })
    await expect(contactForm.getByRole('checkbox')).toHaveCount(1)
    if (viewport.width < 640) {
      // On a phone the section only groups its parts (display: contents); measure the form.
      const formBox = (await contactForm.locator('form').boundingBox())!
      const wheelBox = (await wheel.boundingBox())!
      expect(formBox.width).toBeGreaterThanOrEqual(viewport.width - 48)
      expect(wheelBox.y).toBeGreaterThanOrEqual(formBox.y + formBox.height)
      await page.setViewportSize({ width: viewport.width, height: viewport.height - 200 })
      await assertNoHorizontalOverflow(page)
      await phoneInput.scrollIntoViewIfNeeded()
      await expect(phoneInput).toBeInViewport({ ratio: 1 })
      await spinBtn.scrollIntoViewIfNeeded()
      await expect(spinBtn).toBeInViewport({ ratio: 1 })
      await page.setViewportSize(viewport)
    }
    expect(await phoneInput.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBe(16)
    await capture(page, 'form', testInfo.project.name)
    await expect(contactForm.getByText(/Имеются противопоказания/)).toHaveCount(0)
    await expect(contactForm.getByText('Условия акции · 18+', { exact: true })).toHaveCount(0)
    await expect(
      contactForm.getByText(/18\+|Сертификат действует|Используется однократно/)
    ).toHaveCount(0)
    await expect(contactForm.getByText(/Не суммируется с акциями|ИНН 7728309333/)).toHaveCount(0)
    await expect(contactForm.getByRole('list', { name: 'Услуги по сертификатам' })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(contactForm).toBeVisible()
    await assertNoHorizontalOverflow(page)

    await expect(
      page.getByText(
        /Имеются противопоказания|Необходима консультация специалиста|Подарки и условия|^Политика/
      )
    ).toHaveCount(0)
    await expect(page.locator('a[href*="privacy-policy"]')).toHaveCount(0)
    await expect(wheel).toBeInViewport({ ratio: 1 })
    await expect(contactForm.locator('input[type=tel]')).toHaveCount(1)
    const buttonTop = () => spinBtn.evaluate((el) => el.getBoundingClientRect().top + scrollY)
    const buttonBefore = await buttonTop()
    await spinBtn.click()
    // One submit reports every invalid field; focus lands on the first one.
    await expect(phoneInput).toBeFocused()
    await expect(phoneInput).toHaveAttribute('aria-invalid', 'true')
    await expect(phoneInput).toHaveAccessibleDescription('Укажите номер телефона')
    await expect(contactForm.locator('input[name=name]')).toHaveCount(0)
    await expect(pdnCheckbox).toHaveAttribute('aria-invalid', 'true')
    // A single edge, no visible validation copy. The error stays accessible by description.
    const errorId = await phoneInput.getAttribute('aria-describedby')
    const errorBox = await page.locator(`[id="${errorId}"]`).boundingBox()
    expect(errorBox?.width).toBeLessThanOrEqual(1)
    expect(
      await phoneInput.evaluate((input) => {
        const style = getComputedStyle(input)
        return parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth)
      })
    ).toBeLessThanOrEqual(0)
    await expect(wheel.getByRole('listitem')).toHaveCount(6)
    await expect(wheel.getByRole('button')).toHaveCount(0)
    expect(await buttonTop()).toBe(buttonBefore)
    await expect(phoneInput).toHaveCSS('box-shadow', 'none')
    await expect
      .poll(() =>
        phoneInput.evaluate((input) => {
          const style = getComputedStyle(input)
          return style.outlineColor === style.borderColor && style.outlineWidth === '2px'
        })
      )
      .toBe(true)

    // The consent link receives clicks on its text independently of the checkbox label.
    const consentLinkHits = await page.locator('.campaign-consent a').evaluateAll((links) =>
      links.map((link) => {
        const box = link.getBoundingClientRect()
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        return hit === link || link.contains(hit)
      })
    )
    expect(consentLinkHits).toEqual([true])
    expect(
      (await page.locator('.campaign-consent a').boundingBox())!.height
    ).toBeGreaterThanOrEqual(44)
    await assertZeroAxeViolations(page)
    await capture(page, 'validation', testInfo.project.name)
    const sizeBeforeKeyboard = page.viewportSize()!
    if (sizeBeforeKeyboard.width < 500) {
      await page.setViewportSize({ width: sizeBeforeKeyboard.width, height: 160 })
      await expect(phoneInput).toBeInViewport({ ratio: 1 })
      await expect(phoneInput).toBeFocused()
      await page.setViewportSize(sizeBeforeKeyboard)
    }

    // 7. Fill unique phone per project with paste-style RU format "8 (910) ..." & mandatory PDn consent
    const projectSuffix =
      testInfo.project.name === 'mobile-android-360'
        ? '11101'
        : testInfo.project.name === 'mobile-ios-390'
          ? '11102'
          : '11103'
    const rawPhone = `8 (910) 55${projectSuffix.slice(0, 1)}-${projectSuffix.slice(1, 3)}-${projectSuffix.slice(3, 5)}`

    await phoneInput.fill(rawPhone)
    await spinBtn.click()
    await expect(pdnCheckbox).toBeFocused()
    await expect(pdnCheckbox).toBeInViewport({ ratio: 1 })
    await expect(pdnCheckbox).toHaveAccessibleDescription(
      'Отметьте согласие, чтобы получить подарок'
    )
    const consentTarget = '48px'
    await expect(pdnCheckbox).toHaveCSS('width', consentTarget)
    await expect(pdnCheckbox).toHaveCSS('height', consentTarget)
    expect(await pdnCheckbox.evaluate((el) => getComputedStyle(el, '::before').borderWidth)).toBe(
      '2px'
    )
    await capture(page, 'consent-error', testInfo.project.name)

    // Check mandatory PDn checkbox
    await pdnCheckbox.check()
    await expect(pdnCheckbox).not.toHaveAttribute('aria-invalid')
    const valid = await phoneInput.inputValue()
    await phoneInput.press('End')
    await phoneInput.pressSequentially('99999')
    await expect(phoneInput).toHaveValue(valid)
    await phoneInput.press('Backspace')
    await expect(phoneInput).toHaveValue(valid.slice(0, -1))
    await phoneInput.pressSequentially(valid.slice(-1))
    await phoneInput.evaluate((el: HTMLInputElement) => el.setSelectionRange(4, 7))
    await phoneInput.pressSequentially('912')
    await expect(phoneInput).toHaveValue(valid.replace('910', '912'))
    await phoneInput.fill('+123456789012345')
    await phoneInput.pressSequentially('67')
    await expect(phoneInput).toHaveValue('+123456789012345')
    await phoneInput.clear()
    await phoneInput.fill(rawPhone + '5')
    await spinBtn.click()
    await expect(phoneInput).toHaveValue('')
    await expect(phoneInput).toHaveAccessibleDescription(/После \+7 должно быть 10 цифр/)
    await expect(contactForm.getByRole('alert')).toContainText('Проверьте номер')
    await expect(phoneInput).toBeFocused()
    await phoneInput.fill(rawPhone)
    const fullMotion = testInfo.project.name === 'mobile-android-360'
    const switchToReducedMotion = testInfo.project.name === 'mobile-ios-390'
    if (fullMotion || switchToReducedMotion) {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
    }
    // Reproduce a delayed recovery racing a valid spin. Start both requests together,
    // so keyboard checks and axe scans cannot consume either request's timeout.
    const recoveryPath = '**/api/public/campaigns/bellarti-winter/recovery'
    await page.route(
      recoveryPath,
      async (route) => {
        const spin = await page.waitForResponse(
          (response) => response.url().endsWith('/bellarti-winter/spin') && response.ok()
        )
        const { entitlement } = await spin.json()
        await route.fulfill({ json: { entitlement: { ...entitlement, code: 'STALE-RECOVERY' } } })
      },
      { times: 1 }
    )
    const recovering = page.waitForRequest(recoveryPath)
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await recovering
    await spinBtn.click()
    if (fullMotion || switchToReducedMotion) {
      await expect(pdnCheckbox).toBeDisabled()
      await expect(page.locator('p[aria-live="polite"]')).toHaveText('Колесо вращается…')
      await expect(page.getByLabel('Колесо подарков')).toBeInViewport({ ratio: 1 })
    }
    if (switchToReducedMotion) {
      await expect
        .poll(() =>
          page.evaluate(
            (turn) =>
              document
                .getAnimations()
                .some((animation) => animation.effect?.getTiming().duration === turn),
            TURN_MS
          )
        )
        .toBe(true)
      await page.emulateMedia({ reducedMotion: 'reduce' })
    }

    // 8. Result certificate appears with a real code and booking link.
    const codeLocator = page.locator('text=/REME-[2-9A-HJ-NP-Z]{8}/').first()
    await expect(codeLocator).toBeVisible({ timeout: switchToReducedMotion ? 2000 : 15_000 })
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
    const issuedCode = (await codeLocator.textContent())!.trim()
    expect(issuedCode).toMatch(/^REME-[2-9A-HJ-NP-Z]{8}$/)
    await expect(page.getByText('STALE-RECOVERY')).toHaveCount(0)

    await page.getByRole('article').evaluate(async (certificate) => {
      await Promise.allSettled(
        certificate
          .getAnimations({ subtree: true })
          .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
          .map((animation) => animation.finished)
      )
    })
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    expect(blockedTrackers).toEqual([])
    await expect(
      page.getByText(
        /Условия сертификата|Покажите промокод|Выбрать время в клинике|Разрешить звонок/
      )
    ).toHaveCount(0)
    await expect(page.getByRole('article')).not.toContainText(
      /18\+|Однократно|По номеру телефона|Не суммируется с акциями|Бонусы не применяются/i
    )
    const call = page.getByRole('link', { name: 'Позвонить в клинику' })
    await expect(call).toHaveAttribute('href', /^tel:\+7\d{10}$/)
    await expect(call).toBeInViewport({ ratio: 1 })
    // The tap is counted; stop the browser from handing the number to the system.
    await call.evaluate((link) => link.addEventListener('click', (event) => event.preventDefault()))
    const counted = page.waitForResponse(
      (response) => !!response.request().postData()?.includes('"clinic_call"')
    )
    await call.click()
    expect((await counted).status()).toBe(204)
    await expect(page.locator('[data-booking]')).toHaveAccessibleName('Записаться')
    await expect(page.locator('[data-booking]')).toBeInViewport({ ratio: 1 })
    expect(await page.locator('[data-booking]').getAttribute('href')).not.toContain(issuedCode)

    await expect(page.getByRole('button', { name: /QR для проверки в клинике/ })).toHaveCount(0)
    const codeAction = page.locator('.certificate-field').getByRole('button')
    await expect(codeAction).toHaveCount(1)
    await expect(codeAction).toHaveAccessibleName('Копировать')
    await expect(codeAction).toBeEnabled()
    await expect(page.getByRole('article').locator('[download]')).toHaveCount(0)
    await expect(page.getByRole('img', { name: 'QR-код сертификата' })).toHaveCount(0)
    if (testInfo.project.name === 'desktop-1440') {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await page.getByRole('button', { name: 'Копировать', exact: true }).click()
      await expect(page.getByRole('button', { name: 'Готово', exact: true })).toBeFocused()
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(issuedCode)
    }

    // A failed background refresh must not take an already displayed code away.
    await page.route(recoveryPath, (route) => route.fulfill({ status: 503 }), { times: 1 })
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await expect(page.getByText(/Не удалось обновить статус/)).toBeVisible()
    await expect(page.locator('[data-booking]')).toBeVisible()
    // 9. Reload same browser -> HttpOnly bounded recovery cookie restores EXACT same certificate (AT-07)
    // without flashing the wheel before /recovery resolves.
    await capture(page, 'certificate', testInfo.project.name)
    let releaseReloadRecovery!: () => void
    const holdReloadRecovery = new Promise<void>((resolve) => {
      releaseReloadRecovery = resolve
    })
    await page.route(
      recoveryPath,
      async (route) => {
        await holdReloadRecovery
        await route.continue()
      },
      { times: 1 }
    )
    const reloadDone = page.reload()
    await page.waitForLoadState('domcontentloaded')
    await expect(contactForm).toHaveCount(0)
    releaseReloadRecovery()
    await reloadDone
    await expect(page.locator(`text=${issuedCode}`).first()).toBeVisible({ timeout: 10_000 })
    // A recovered certificate does not pull focus: nothing was pressed on this load.
    await expect(page.getByRole('heading', { level: 1 })).not.toBeFocused()

    // The certificate offers no call reminder: no button, no consent text, no request.
    const reminders = page.getByRole('button', { name: 'Напомнить о подарке звонком' })
    await expect(reminders).toHaveCount(0)
    await expect(
      page.getByText(/Нажимая «Напомнить|Позвоним по указанному номеру|Имеются противопоказания/)
    ).toHaveCount(0)
    await expect(
      page.locator('a[href*="advertising-consent"],a[href*="privacy-policy"]')
    ).toHaveCount(0)
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)

    await page.route(recoveryPath, (route) => route.fulfill({ status: 503 }), { times: 1 })
    await page.reload()
    await expect(
      page.getByRole('heading', { name: 'Не удалось загрузить сертификат' })
    ).toBeVisible()
    await expect(contactForm).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'К акции', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Повторить', exact: true }).click()
    await expect(page.getByText(issuedCode, { exact: true })).toBeVisible()
    await expect(reminders).toHaveCount(0)

    // Reminders are no longer offered: the API accepts only a withdrawal of an earlier consent.
    const recovery = await page.request.post('/api/public/campaigns/bellarti-winter/recovery', {
      headers: { origin: baseURL },
    })
    const { entitlement } = await recovery.json()
    const optIn = await page.request.post('/api/public/campaigns/bellarti-winter/reminders', {
      headers: { origin: baseURL },
      data: { entitlementId: entitlement.id, enabled: true },
    })
    expect(optIn.status()).toBe(400)
    const optOut = await page.request.post('/api/public/campaigns/bellarti-winter/reminders', {
      headers: { origin: baseURL },
      data: { entitlementId: entitlement.id, enabled: false },
    })
    expect(await optOut.json()).toEqual({ remindersEnabled: false })

    // 10. Clean context (different browser/device) with same phone -> already-participated with ZERO code leak (AT-08)
    const cleanContext = await browser.newContext({
      baseURL,
      viewport: page.viewportSize() ?? { width: 390, height: 844 },
    })
    const cleanPage = await cleanContext.newPage()
    await cleanPage.emulateMedia({ reducedMotion: 'reduce' })
    await cleanPage.goto('/c/bellarti-winter', { waitUntil: 'networkidle' })
    const cleanPhone = cleanPage.getByLabel('Телефон для сертификата')
    await cleanPhone.fill(rawPhone)
    await expect(cleanPhone).toHaveValue(/\+7/)
    await cleanPage.getByRole('checkbox').first().check({ force: true })
    await cleanPage.getByRole('button', { name: /Крутить колесо/i }).click()

    await expect(cleanPage.getByText(/Повторное участие недоступно/i)).toBeVisible({
      timeout: 10_000,
    })
    // Verify issued promo code is NOT disclosed to unauthenticated re-submission!
    await expect(cleanPage.locator(`text=${issuedCode}`)).toHaveCount(0)
    await cleanPage.getByRole('button', { name: 'Ввести другой номер' }).click()
    await expect(cleanPhone).toBeFocused()
    await expect(cleanPhone).toHaveValue('')
    await expect(cleanPage.getByRole('checkbox')).not.toBeChecked()
    await cleanContext.close()
  })

  test('recovers the same reservation after losing the entire draw response', async ({
    request,
    baseURL,
  }) => {
    const path = '/api/public/campaigns/first-visit/attempt'
    const headers = { origin: baseURL! }
    const body = { revision: 1, journey: crypto.randomUUID() }
    const restore = () => request.post(path, { headers, data: { ...body, action: 'restore' } })
    await restore()
    // Independent transport receives the response but never installs its Set-Cookie.
    const first = await fetch(baseURL + path, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        cookie: (await request.storageState()).cookies
          .map((c) => c.name + '=' + c.value)
          .join('; '),
      },
      body: JSON.stringify({ ...body, action: 'draw' }),
    })
    expect(first.status).toBe(200)
    const prize = await first.json()
    expect(await (await restore()).json()).toEqual(prize)
    expect(
      await (await request.post(path, { headers, data: { ...body, action: 'draw' } })).json()
    ).toEqual(prize)
  })

  test('two tabs drawing before the first cookie lands share the same reservation', async ({
    page,
    context,
  }) => {
    const other = await context.newPage()
    for (const tab of [page, other]) {
      await tab.setViewportSize({ width: 390, height: 844 })
      await tab.emulateMedia({ reducedMotion: 'reduce' })
      await tab.goto('/c/first-visit', { waitUntil: 'networkidle' })
    }
    const release = Promise.withResolvers<undefined>()
    // Hydration may still be restoring a previous hold on this same endpoint.
    const isDraw = (request: Request) =>
      request.url().endsWith('/attempt') && request.postDataJSON()?.action === 'draw'
    await page.route('**/attempt', async (route) => {
      if (isDraw(route.request())) await release.promise
      await route.continue()
    })
    const first = page.waitForResponse((response) => isDraw(response.request()))
    const second = other.waitForResponse((response) => isDraw(response.request()))
    const sent = page.waitForRequest(isDraw)
    try {
      await page.getByRole('button', { name: 'Крутить колесо' }).click()
      await sent
      await other.getByRole('button', { name: 'Крутить колесо' }).click()
      await expect(other.getByRole('button', { name: /Выбираем подарок/ })).toBeDisabled()
    } finally {
      release.resolve(undefined)
    }
    const [left, right] = await Promise.all([first, second])
    expect(left.status()).toBe(200)
    expect(right.status()).toBe(200)
    expect(await left.json()).toEqual(await right.json())
  })

  test('spin first reserves both choices until one is confirmed and retries a failed claim', async ({
    browser,
  }, info) => {
    const size = info.project.use.viewport!
    const recordVideo = process.env.REME_VIDEO ? { dir: process.env.REME_VIDEO, size } : undefined
    const ctx = await browser.newContext({
      viewport: size,
      isMobile: size.width < 500,
      hasTouch: size.width < 500,
      baseURL,
      locale: 'ru-RU',
      recordVideo,
    })
    const page = await ctx.newPage()
    const video = page.video()
    try {
      // A fast device clock must not cancel a fresh five-minute reservation.
      await page.clock.setFixedTime(new Date(Date.now() + 6 * 60_000))
      await page.goto('/c/first-visit', { waitUntil: 'networkidle' })
      const form = page.locator('[data-contact-form]')
      const wheel = page.getByRole('region', { name: 'Колесо подарков' })
      // A compact page opens on the wheel; a wide one shows the form beside it from the start.
      const compact = size.width < 56 * 16
      if (compact) {
        await expect(form.locator('input[type=tel]')).toBeHidden()
        const hint = page.getByText('Телефон нужен, чтобы забрать подарок', { exact: true })
        const button = form.getByRole('button', { name: 'Крутить колесо' })
        await expect(button.locator('svg')).toHaveCount(0)
        await expect(hint).toBeInViewport({ ratio: 1 })
        const start = (await button.boundingBox())!
        expect((await hint.boundingBox())!.y).toBeGreaterThanOrEqual(start.y + start.height)
      } else await expect(form.locator('input[type=tel]')).toBeVisible()
      await expect(wheel).toBeVisible()
      await assertZeroAxeViolations(page)
      const spin = async (label: RegExp) => {
        const response = page.waitForResponse(
          (r) => r.url().endsWith('/attempt') && r.request().postDataJSON().action !== 'restore'
        )
        await page.getByRole('button', { name: label }).click()
        const r = await response
        expect(r.ok()).toBe(true)
        const data = await r.json()
        expect(JSON.stringify(data)).not.toMatch(/code|weight|stock|phone|token|secret/i)
        expect(data.landingOffsetRatio).toBeGreaterThanOrEqual(0.2)
        expect(data.landingOffsetRatio).toBeLessThanOrEqual(0.8)
        await expect
          .poll(() =>
            page.evaluate(
              (turn) =>
                document.getAnimations().some((a) => a.effect?.getTiming().duration === turn),
              TURN_MS
            )
          )
          .toBe(true)
        await expect(page.getByText('Показать результат')).toHaveCount(0)
        return data
      }
      const position = async () =>
        wheel.locator('[data-wheel-rim]').evaluate((el) => {
          const { x, y, width } = el.getBoundingClientRect()
          return [Math.round(x), Math.round(y + window.scrollY), Math.round(width)]
        })
      const initialPosition = await position()
      const phone = '+7916555' + String(size.width).padStart(4, '0')
      if (!compact) {
        await form.locator('input[type=tel]').fill(phone)
        await form.getByRole('checkbox').check()
      }
      const first = await spin(/Крутить колесо/)
      const keep = page.getByRole('button', {
        name: compact ? 'Забрать этот подарок' : 'Получить сертификат',
      })
      await expect(keep).toBeVisible({
        timeout: 8000,
      })
      expect((await ctx.cookies()).some((c) => c.name.startsWith('reme_hold_') && c.httpOnly)).toBe(
        true
      )
      await assertZeroAxeViolations(page)
      await expect(page.getByText(/Бронь до/)).toHaveCount(0)
      // The gift lies on its ticket alone; the wheel returns for the second turn.
      await expect(wheel).toBeHidden()
      await expect(page.getByRole('timer')).toHaveCount(0)
      await expect(form.getByText(/Этот подарок сохранится/)).toHaveCount(0)
      const replace = page.getByRole('button', { name: 'Крутить ещё раз' })
      const buttonShape = (button: typeof keep) =>
        button.evaluate((el) => {
          const { width, height, borderRadius, fontSize } = getComputedStyle(el)
          return { width, height, borderRadius, fontSize }
        })
      expect(await buttonShape(replace)).toEqual(await buttonShape(keep))
      const other = await spin(/Крутить ещё раз/)
      // The first gift and the whole turning wheel share one screen.
      if (!compact) expect(await position()).toEqual(initialPosition)
      await expect(wheel.locator('[data-wheel-rim]')).toBeInViewport({ ratio: 0.99 })
      await expect(form.getByText('Первый подарок сохранён')).toBeInViewport({ ratio: 1 })
      await expect(form.locator('.gift-amount')).toBeInViewport({ ratio: 1 })
      await expect(page.getByRole('timer')).toHaveCount(0)
      if (!compact) {
        const [panel, dial] = await Promise.all([form.boundingBox(), wheel.boundingBox()])
        expect(Math.abs(panel!.y + panel!.height / 2 - dial!.y - dial!.height / 2)).toBeLessThan(2)
      }
      expect(other.firstPrize.winningSectorId).toBe(first.winningSectorId)
      expect(other.winningSectorId).not.toBe(first.winningSectorId)
      expect(other.expiresAtMs).toBe(first.expiresAtMs)
      const options = page.getByRole('radio')
      await expect(options).toHaveCount(2, { timeout: 8000 })
      await expect(page.getByRole('timer')).toHaveCount(0)
      const choose = page.getByRole('button', {
        name: compact ? 'Забрать подарок' : 'Получить сертификат',
      })
      if (compact) {
        const labels = await page.locator('.prize-option').allInnerTexts()
        await page.reload({ waitUntil: 'networkidle' })
        await expect(options).toHaveCount(2)
        expect(await page.locator('.prize-option').allInnerTexts()).toEqual(labels)
      }
      await expect(choose).toBeDisabled()
      await expect(page.getByRole('radio', { checked: true })).toHaveCount(0)
      await assertZeroAxeViolations(page)
      await page
        .locator('.prize-option')
        .nth(compact ? 0 : 1)
        .click()
      await expect(choose).toBeEnabled()
      await expect(options.nth(compact ? 0 : 1)).toBeChecked()
      await choose.click()
      if (!compact) {
        await expect(page.getByRole('article')).toContainText(/REME-/, { timeout: 10_000 })
        await assertNoHorizontalOverflow(page)
        await assertZeroAxeViolations(page)
        return
      }
      const submit = page.getByRole('button', { name: 'Получить сертификат' })
      await expect(submit).toBeVisible()
      await expect(submit.locator('svg')).toHaveCount(0)
      await form.locator('input[type=tel]').focus()
      await expect(form.locator('input[type=tel]')).toHaveCSS('outline-offset', '2px')
      await form.locator('input[type=tel]').fill('123')
      const typed = await form.locator('input[type=tel]').inputValue()
      await expect(page.getByRole('button', { name: 'Вернуться к выбору' })).toHaveCount(0)
      const selectedGift = await form.locator('.gift-amount').innerText()
      // Compare the two settled layouts, independently of the animation from the selected radio.
      const amountTop = () =>
        page.locator('.campaign-ticket .gift-amount').evaluate(async (amount) => {
          await Promise.allSettled(amount.getAnimations().map((animation) => animation.finished))
          const top = () =>
            amount.getBoundingClientRect().top -
            amount.closest('.gift-face')!.getBoundingClientRect().top
          const normal = top()
          const root = document.documentElement
          const original = root.style.fontSize
          root.style.fontSize = '150%'
          const enlarged = top()
          root.style.fontSize = original
          return { normal, enlarged }
        })
      const beforeSeal = await amountTop()
      // Looking up the data policy must preserve both the chosen prize and the unfinished form.
      await form.getByRole('link', { name: /обработку данных/ }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toBeHidden()
      await expect(form.locator('.gift-amount')).toHaveText(selectedGift)
      await expect(form.locator('input[type=tel]')).toHaveValue(typed)
      await form.locator('input[type=tel]').clear()
      await expect(wheel).toBeHidden()
      await expect(replace).toHaveCount(0)
      // Errors are red edges only: the claim button stays under the finger.
      // Measure the resting edge: the ticket rises into place, and on WebKit the press scale
      // outlasts click().
      const submitTop = () =>
        submit.evaluate(async (el) => {
          const moving = document
            .getAnimations()
            .filter(({ effect }) => (effect as KeyframeEffect).target?.contains(el))
          await Promise.all(moving.map((animation) => animation.finished))
          return el.getBoundingClientRect().top + window.scrollY
        })
      const submitBefore = await submitTop()
      await submit.click()
      await expect(form.locator('input[type=tel]')).toHaveAttribute('aria-invalid', 'true')
      await expect(form.locator('input[type=tel]')).toBeFocused()
      expect(await submitTop()).toBe(submitBefore)
      await assertZeroAxeViolations(page)
      await form.locator('input[type=tel]').fill(phone)
      await form.getByRole('checkbox').check()
      const path = '**/api/public/campaigns/first-visit/spin'
      const beforeClaim = await ctx.cookies()
      expect(beforeClaim.filter((cookie) => cookie.name.startsWith('reme_hold_'))).toMatchObject([
        { name: expect.stringMatching(/^reme_hold_[a-f0-9]{20}$/), httpOnly: true },
      ])
      let committedCode: string | undefined
      // Lose the response after SQLite committed. The replay must recover that same code.
      await page.route(
        path,
        async (route) => {
          const response = await route.fetch()
          expect(response.ok()).toBe(true)
          committedCode = (await response.json()).entitlement.code
          await route.abort()
        },
        { times: 1 }
      )
      const initial = page.waitForRequest(path)
      await submit.click()
      await expect(form.getByRole('alert')).toHaveText(
        'Нет ответа. Нажмите ещё раз, это безопасно.'
      )
      await expect(submit).toBeInViewport({ ratio: 1 })
      await capture(page, 'claim-retry', info.project.name)
      const retry = page.waitForRequest(path)
      await submit.click()
      expect((await initial).postDataJSON().selection).toEqual({
        sectorId: first.winningSectorId,
        respun: true,
      })
      expect((await retry).postDataJSON().idempotencyKey).toBe(
        (await initial).postDataJSON().idempotencyKey
      )
      await expect(page.locator('[data-booking]')).toBeInViewport({ ratio: 1 })
      expect(committedCode).toMatch(/^REME-/)
      await expect(page.getByRole('article')).toContainText(committedCode!)
      await assertNoHorizontalOverflow(page)
      await assertZeroAxeViolations(page)
      await expect(page.locator('.campaign-ticket .gift-amount')).toHaveText(selectedGift)
      const afterSeal = await amountTop()
      expect(Math.abs(afterSeal.normal - beforeSeal.normal)).toBeLessThan(1)
      expect(Math.abs(afterSeal.enlarged - beforeSeal.enlarged)).toBeLessThan(1)
      // route.fetch can apply Set-Cookie before abort. Simulate losing even those headers.
      await ctx.clearCookies()
      await ctx.addCookies(beforeClaim)
      const restored = page.waitForResponse(
        (r) => r.url().endsWith('/attempt') && r.request().postDataJSON().action === 'restore'
      )
      await page.reload()
      await expect(page.getByRole('article')).toContainText(committedCode!)
      const restoration = await restored
      await restoration.finished()
      // Repeat in the order where the certificate exchange wins the race against restore.
      const late = await ctx.request.post('/api/public/campaigns/first-visit/attempt', {
        headers: { origin: baseURL },
        data: restoration.request().postDataJSON(),
      })
      expect(late.ok()).toBe(true)
      const recovered = await ctx.cookies()
      expect(recovered.some((cookie) => cookie.name.startsWith('reme_hold_'))).toBe(false)
      expect(
        recovered.some((cookie) => cookie.name === 'reme_rec_first-visit' && cookie.httpOnly)
      ).toBe(true)
    } finally {
      await ctx.close()
      if (video && recordVideo)
        await video.saveAs(recordVideo.dir + '/' + info.project.name + '.webm')
    }
  })

  test('loads the external counters with existing clinic consent', async ({ page }) => {
    const trackers: string[] = []
    await page.route(/^https:\/\/(mc\.yandex\.ru|top-fwz1\.mail\.ru)\//, async (route) => {
      trackers.push(new URL(route.request().url()).hostname)
      await route.fulfill({ contentType: 'text/javascript', body: '' })
    })
    await page
      .context()
      .addCookies([{ name: 'reme_analytics_consent', value: 'granted', url: baseURL }])

    await page.goto('/c/bellarti-winter')
    await expect.poll(() => trackers.toSorted()).toEqual(['mc.yandex.ru', 'top-fwz1.mail.ru'])
    const init = await page.evaluate(() =>
      (window.ym as { a?: unknown[][] })?.a?.find((args) => args[1] === 'init')
    )
    expect(init?.[2]).toMatchObject({ trackLinks: false })
  })
})

test('workspace lists and filters are accessible at the device width', async ({ page }) => {
  const hydrationErrors: string[] = []
  page.on('console', (message) => {
    if (/hydration.*mismatch/i.test(message.text())) hydrationErrors.push(message.text())
  })
  const session = await signIn(page.request, baseURL)
  expect(session.ok()).toBe(true)
  for (const route of ['campaigns', 'leads', 'analytics', 'redeem', 'settings']) {
    await page.goto('/admin/' + route)
    await expect(page).toHaveURL(baseURL + '/admin/' + route)
    await page.evaluate(() => document.fonts.ready)
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    if (route === 'redeem') {
      await expect(page.getByText(/Сгорают за/)).toHaveCount(0)
      await expect(page.getByRole('button', { name: /Мои погашения за смену/ })).toBeVisible()
      const query = page.getByRole('searchbox', { name: 'Код или телефон' })
      await expect(page.getByRole('button', { name: 'Найти', exact: true })).toBeVisible()
      await query.fill('12')
      await expect(page.getByText(/Для поиска по телефону введите/)).toBeVisible()
      await query.fill('TEST-' + 'X'.repeat(95))
      await expect(page.getByText('Тестовый код — погашение запрещено')).toBeVisible()
      await assertNoHorizontalOverflow(page)
    }
    if (route === 'settings' && !process.env.E2E_BASE_URL) {
      await expect(page.getByRole('button', { name: 'Проверить отправку' })).toBeDisabled()
      const settings = await page.request.get('/api/admin/settings')
      expect(settings.status()).toBe(200)
      const {
        settings: { revision, dataRetentionDays },
      } = await settings.json()
      const updates = { headers: { origin: baseURL }, data: { revision, dataRetentionDays } }
      const first = await page.request.patch('/api/admin/settings', updates)
      expect(first.status()).toBe(200)
      const stale = await page.request.patch('/api/admin/settings', updates)
      expect(stale.status()).toBe(409)
      expect((await stale.json()).error.code).toBe('SETTINGS_CHANGED')
      const staleTest = await page.request.post('/api/admin/settings/telegram-test', {
        headers: updates.headers,
        data: { revision },
      })
      expect(staleTest.status()).toBe(409)
      expect((await staleTest.json()).error.code).toBe('SETTINGS_CHANGED')
    }
    if (page.viewportSize()!.width < 768) {
      const small = await page
        .locator(
          'input:visible:not([type=checkbox]):not([type=radio]),textarea:visible,select:visible'
        )
        .evaluateAll((fields) =>
          fields
            .filter((field) => parseFloat(getComputedStyle(field).fontSize) < 16)
            .map((field) => field.id)
        )
      expect(small).toEqual([])
      if (route === 'settings') {
        const toggle = page.getByRole('switch', { name: /Отправлять уведомления/ })
        await expect(toggle).toBeVisible()
        const box = await toggle.boundingBox()
        expect(box?.width).toBeGreaterThanOrEqual(44)
        expect(box?.height).toBeGreaterThanOrEqual(44)
        await page.getByRole('tab', { name: /Сотрудники|Команда/ }).click()
        await page.getByRole('button', { name: 'Добавить сотрудника' }).click()
        const dialog = page.getByRole('dialog', { name: 'Новый сотрудник клиники' })
        const name = dialog.getByLabel('Имя и фамилия')
        await name.fill('Я')
        await dialog.getByLabel('Рабочая почта').fill('user@example.test')
        const pass = dialog.getByLabel('Пароль для входа')
        await pass.fill('small')
        await dialog.getByRole('button', { name: 'Добавить', exact: true }).click()
        await expect(name).toBeFocused()
        await expect(name).toHaveAttribute('aria-invalid', 'true')
        await expect(pass).toHaveAttribute('aria-invalid', 'true')
        await assertZeroAxeViolations(page)
      }
      if (route === 'campaigns') {
        const menu = page.getByRole('button', { name: 'Меню разделов' })
        await menu.click()
        await page.getByRole('button', { name: 'Выйти', exact: true }).focus()
        await page.keyboard.press('Tab')
        await expect(menu).toHaveAttribute('aria-expanded', 'false')
        await menu.click()
        await page.keyboard.press('Escape')
        await expect(menu).toBeFocused()
        await expect(menu).toHaveAttribute('aria-expanded', 'false')
      }
    }
  }
  expect(hydrationErrors).toEqual([])
})

test('campaign metrics drill down and the editor previews a specific certificate without saving', async ({
  page,
}, testInfo) => {
  const session = await signIn(page.request, baseURL)
  expect(session.ok()).toBe(true)
  await page.goto('/admin/campaigns')
  const row = page.locator('[data-campaign-row="cmp-bellarti-winter"]')
  await row.getByRole('link', { name: /Аналитика акции/ }).click()
  await expect(page).toHaveURL(
    baseURL + '/admin/analytics?campaignId=cmp-bellarti-winter&period=all'
  )
  await expect(page.getByRole('combobox', { name: 'Акция', exact: true })).toHaveValue(
    'cmp-bellarti-winter'
  )
  await assertNoHorizontalOverflow(page)
  const stats = await page.request.get(
    '/api/admin/analytics/overview?campaignId=cmp-bellarti-winter&period=all'
  )
  expect(stats.ok()).toBe(true)
  const { kpis, outcomes } = await stats.json()
  await expect(page.getByRole('heading', { name: 'Статусы сертификатов' })).toHaveCount(
    kpis.issued ? 1 : 0
  )
  // «Действуют» is what is left of the total, so count it independently.
  const live = await page.request.post('/api/admin/leads', {
    headers: { origin: baseURL },
    data: { campaignId: 'cmp-bellarti-winter', status: 'ISSUED' },
  })
  expect(outcomes.active).toBe((await live.json()).total)
  await page.goto('/admin/campaigns/cmp-bellarti-winter/edit')
  await expect(page.getByRole('tab', { name: /^Подарки/ })).toBeVisible()
  await assertNoHorizontalOverflow(page)
  await assertZeroAxeViolations(page)
  await page.getByRole('tab', { name: 'Проверка', exact: true }).click()
  const samples = page.getByRole('combobox', { name: 'Подарок для предпросмотра' })
  const current = page.locator('[data-surface="campaign"] article')
  await expect(samples.locator('option')).toHaveCount(6)
  await assertZeroAxeViolations(page)
  await capture(page, 'certificates', testInfo.project.name)
  await samples.selectOption({ index: 1 })
  await assertNoHorizontalOverflow(page)
  if (page.viewportSize()!.width < 768) {
    await expect(
      page.getByRole('button', { name: 'Изменения сохранены', exact: true })
    ).toHaveAttribute('aria-disabled', 'true')
    const next = page.getByRole('button', { name: 'Следующий сертификат' })
    await expect(next).toBeFocused()
    await next.click()
    await expect(current).toContainText(/Массаж/)
    await page.getByRole('button', { name: 'Предыдущий сертификат' }).click()
  } else {
    await expect(samples.locator('option:checked')).toContainText(/4\s000/)
    await page.getByRole('button', { name: 'Изменить подарок', exact: true }).click()
    await expect(page.getByRole('textbox', { name: /Надпись на колесе/ })).toBeFocused()
    await page.getByRole('tab', { name: 'Проверка', exact: true }).click()
  }
  await expect(current).toContainText(/4\s000/)
  await assertZeroAxeViolations(page)
  await capture(page, 'preview-prize', testInfo.project.name)
})

test('phone first with optional second spin, revision conflict and masked reception matches', async ({
  page,
  request,
  playwright,
}, info) => {
  const width = page.viewportSize()!.width
  const headers = { origin: baseURL }
  const login = await signIn(page.request, baseURL)
  expect(login.ok(), 'sign-in ' + login.status()).toBe(true)
  const creation = await page.request.post('/api/admin/campaigns', {
    headers,
    data: { name: 'Проверка бронирования ' + width, slug: 'audit-' + width + '-' + info.retry },
  })
  expect(creation.ok()).toBe(true)
  const { campaign } = await creation.json()
  const draft = campaign.editor
  expect(draft.form.fields.filter((field: { enabled: boolean }) => field.enabled)).toMatchObject([
    { key: 'name', required: false },
    { key: 'phone', required: true },
  ])
  expect(draft.appearance).toMatchObject({ pageLayout: 'form_first', allowRespin: false })
  expect(draft.sectors.some((s: { featured?: boolean }) => s.featured)).toBe(false)
  draft.appearance.allowRespin = true
  draft.legal.rulesUrl = 'https://reme-clinic.ru/rules'
  draft.legal.rulesDocument = 'Действуют условия на дату выдачи подарка.'
  draft.sectors[0].featured = true
  const endpoint = '/api/admin/campaigns/' + campaign.id
  const saved = await page.request.patch(endpoint, { headers, data: draft })
  expect(saved.ok()).toBe(true)
  const stale = await page.request.patch(endpoint, { headers, data: draft })
  expect(stale.status()).toBe(409)
  const { editRevision } = (await saved.json()).campaign.editor
  const publication = await page.request.post(endpoint + '/publish', {
    headers,
    data: { editRevision },
  })
  expect(publication.ok()).toBe(true)
  const publicPath = '/api/public/campaigns/' + draft.slug
  const display = await (await request.get(publicPath)).json()
  expect(display.sectors.filter((s: { featured?: boolean }) => s.featured)).toHaveLength(1)
  const suffix = String(8000 + width)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/c/' + draft.slug, { waitUntil: 'networkidle' })
  const fields = page.locator('.campaign-control')
  await expect(fields).toHaveCount(2)
  await expect(fields.first()).toHaveAttribute('name', 'name')
  await fields.first().fill('Тест')
  await page.locator('input[type=tel]').fill('+7900111' + suffix)
  await page.getByRole('checkbox').first().check()
  await page.getByRole('button', { name: /Крутить колесо/ }).click()
  const accept = page.getByRole('button', { name: 'Получить сертификат' })
  await expect(accept).toBeVisible()
  await assertZeroAxeViolations(page)
  await accept.click()
  await expect(page.locator('[data-booking]')).toBeVisible()
  await expect(page.getByText(/REME-[A-Z0-9]{8}/).first()).toBeVisible()
  await expect(page.getByText('Условия сертификата', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Записаться', exact: true })).toBeVisible()
  for (const middle of ['222', '333']) {
    const phone = '+7900' + middle + suffix
    const args = {
      revision: display.revision,
      phone,
      pdnConsent: true,
      journey: crypto.randomUUID(),
    }
    const draw = await request.post(publicPath + '/attempt', {
      headers,
      data: { ...args, action: 'draw' },
    })
    expect(draw.ok()).toBe(true)
    const raw = await draw.json()
    const held = await request.post(publicPath + '/attempt', {
      headers,
      data: { ...args, action: 'respin' },
    })
    expect(held.ok()).toBe(true)
    const prize = await held.json()
    expect(prize.winningSectorId).not.toBe(raw.winningSectorId)
    const claim = await request.post(publicPath + '/spin', {
      headers,
      data: {
        ...args,
        idempotencyKey: crypto.randomUUID(),
        selection: { sectorId: prize.winningSectorId, respun: true },
      },
    })
    expect(claim.ok()).toBe(true)
  }
  const before = (await (await page.request.get(endpoint)).json()).campaign.editor
  const frozen = (await (await page.request.post(publicPath + '/recovery', { headers })).json())
    .entitlement
  expect(
    (
      await page.request.patch(endpoint, {
        headers,
        data: { ...before, slug: before.slug + '-moved' },
      })
    ).status()
  ).toBe(422)
  before.appearance.headline = 'Подарок по новой версии'
  before.legal.rulesDocument = 'Условия следующей версии.'
  const writeDraft = async (data: typeof before) => {
    const savedDraft = await page.request.patch(endpoint, { headers, data })
    expect(savedDraft.ok()).toBe(true)
    return (await savedDraft.json()).campaign.editor.editRevision
  }
  const publish = async (revision: number) => {
    const published = await page.request.post(endpoint + '/publish', {
      headers,
      data: { editRevision: revision },
    })
    expect(published.ok()).toBe(true)
  }
  const getPublic = async () => (await request.get(publicPath)).json()
  const next = await writeDraft(before)
  const staleEnd = await page.request.post(endpoint + '/end', {
    headers,
    data: { editRevision: before.editRevision },
  })
  expect(staleEnd.status()).toBe(409)
  expect((await getPublic()).revision).toBe(display.revision)
  await publish(next)
  const originalRules =
    publicPath + '/document?kind=rules&certificate=1&revision=' + display.revision
  // The request fixture has its own issued gift from the draws above.
  expect(await (await request.get(originalRules)).json()).toEqual({
    text: draft.legal.rulesDocument,
  })
  const anonymous = await playwright.request.newContext({ baseURL })
  try {
    expect((await anonymous.get(originalRules)).status()).toBe(404)
  } finally {
    await anonymous.dispose()
  }
  await page.reload({ waitUntil: 'networkidle' })
  await expect(page.getByRole('article')).toContainText(frozen.code)
  await page.getByRole('link', { name: 'Правила акции' }).click()
  await expect(page.getByRole('dialog')).toContainText(draft.legal.rulesDocument)
  await page.keyboard.press('Escape')
  expect((await getPublic()).appearance.headline).toBe(before.appearance.headline)
  const history = await page.request.get(endpoint + '/versions?revision=' + display.revision)
  expect(history.ok()).toBe(true)
  const { editor, versions } = await history.json()
  expect(versions).toHaveLength(2)
  expect(editor.appearance.headline).toBe(display.appearance.headline)
  expect(
    editor.sectors.reduce((n: number, s: { issuedCount: number }) => n + s.issuedCount, 0)
  ).toBe(3)
  expect((await page.request.patch(endpoint, { headers, data: before })).status()).toBe(409)
  const restored = await writeDraft(editor)
  expect((await getPublic()).appearance.headline).toBe(before.appearance.headline)
  await publish(restored)
  expect(await getPublic()).toMatchObject({
    revision: display.revision + 2,
    appearance: { headline: display.appearance.headline },
  })
  const after = (await (await page.request.post(publicPath + '/recovery', { headers })).json())
    .entitlement
  expect(after).toEqual(frozen)
  expect((await page.request.post(endpoint + '/end', { headers })).ok()).toBe(true)
  await page.context().clearCookies()
  expect((await signIn(page.request, baseURL, RECEPTION)).ok()).toBe(true)
  await page.goto('/admin/redeem', { waitUntil: 'networkidle' })
  for (const path of [
    '/api/admin/campaigns/options',
    '/api/admin/analytics/overview',
    endpoint + '/versions',
  ]) {
    expect((await page.request.get(path)).status(), path).toBe(403)
  }
  for (const path of [
    '/api/admin/leads',
    '/api/admin/leads/export.csv',
    '/api/admin/leads/export.xlsx',
  ]) {
    expect((await page.request.post(path, { headers, data: {} })).status(), path).toBe(403)
  }
  const query = page.locator('#redeem-lookup-input')
  const lookup = page.waitForResponse((res) => res.url().endsWith('/admin/redeem/lookup'))
  await query.fill(suffix)
  const { matches, candidates: masked } = await (await lookup).json()
  expect(matches).toEqual([])
  expect(masked).toHaveLength(3)
  for (const candidate of masked) {
    expect(Object.keys(candidate).sort()).toEqual([
      'campaignName',
      'codeSuffix',
      'entitlementId',
      'expiresAtMsk',
      'issuedAtMsk',
      'phoneSuffix',
      'prizeNominal',
      'status',
    ])
    expect(candidate.phoneSuffix).toBe(suffix)
    expect(candidate.codeSuffix).toHaveLength(4)
  }
  const changed = await page.request.post('/api/admin/redeem/lookup', {
    headers,
    data: { q: 'TEST-INVALID', candidateId: masked[0].entitlementId },
  })
  expect((await changed.json()).matches).toEqual([])
  const candidates = page.getByRole('button', { name: new RegExp('••• ' + suffix) })
  await expect(candidates).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Погасить подарок' })).toHaveCount(0)
  await assertNoHorizontalOverflow(page)
  await assertZeroAxeViolations(page)
  await query.press('ArrowDown')
  await expect(candidates.first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(candidates.nth(1)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article').getByRole('heading', { level: 3 })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(candidates.nth(1)).toBeFocused()
  await candidates.first().click()
  await expect(page.getByRole('button', { name: 'Погасить подарок' })).toHaveCount(1)
  await query.fill('9999')
  await expect(page.getByRole('button', { name: 'Погасить подарок' })).toHaveCount(0)

  // The write commits, then the connection dies. Do not dismiss a still-pending guest.
  await query.fill(after.code)
  await page.getByRole('button', { name: 'Погасить подарок' }).click()
  const posted = Promise.withResolvers<number>()
  const release = Promise.withResolvers<undefined>()
  await page.route(
    '**/entitlements/*/redeem',
    async (route) => {
      const response = await route.fetch()
      posted.resolve(response.status())
      await release.promise
      await route.abort('failed')
    },
    { times: 1 }
  )
  const nextGuest = page.getByRole('button', { name: 'Следующий гость' })
  try {
    await page.getByRole('button', { name: 'Подтвердить погашение', exact: true }).click()
    expect(await posted.promise).toBe(200)
    await expect(nextGuest).toHaveCount(0)
  } finally {
    release.resolve(undefined)
  }
  await expect(page.getByRole('status').filter({ hasText: /Погашен/ })).toBeVisible()
  await expect(nextGuest).toBeEnabled()
})
