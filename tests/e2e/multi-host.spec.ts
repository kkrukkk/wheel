import { assertZeroAxeViolations } from './a11y'
import sharp from 'sharp'
import { startTildaFixture } from './tilda-fixture'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { buildTildaInlineSnippet, buildTildaUtmPassthroughSnippet } from '../../shared/domain/tilda'
import { capture } from './capture'
import { ADMIN } from './sign-in'

const publicOrigin = 'http://wheel.localhost:3124'
const adminOrigin = 'http://admin-wheel.localhost:3124'
const tildaOrigin = 'http://tilda.localhost:3125'
const unknownOrigin = 'http://unlisted.localhost:3124'
const slug = 'bellarti-winter'
const campaignUrl = publicOrigin + '/c/' + slug

/** A wide page lays the photograph on the stage, where it can be mirrored away from the words. */
async function expectWidePhoto(root: Locator, photo: RegExp) {
  await expect
    .poll(() =>
      root
        .locator('.campaign-stage')
        .evaluate((stage) => getComputedStyle(stage, '::before').backgroundImage)
    )
    .toMatch(photo)
}

async function expectFirPortrait(root: Locator, id = 'fir') {
  await expect
    .poll(() => root.evaluate((el) => getComputedStyle(el).backgroundImage))
    .toContain(`/${id}-portrait.webp`)
}

async function signIn(page: Page) {
  await page.goto(adminOrigin)
  await expect(page).toHaveURL(adminOrigin + '/admin/login')
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Рабочая почта').fill(ADMIN.email)
  await page.locator('input[type="password"]').fill(ADMIN.password)
  const [login] = await Promise.all([
    page.waitForResponse((r) => r.url() === adminOrigin + '/api/auth/sign-in/email'),
    page.getByRole('button', { name: 'Войти' }).click(),
  ])
  await expect(page).toHaveURL(adminOrigin + '/admin/today')
  return login
}

test.describe('Isolated production hosts and Tilda', () => {
  test('separates public routing, staff cookies, API origins and CSP', async ({
    page,
    context,
    request,
  }) => {
    await page.goto(publicOrigin + '/?utm_source=tilda')
    await expect(page).toHaveURL(campaignUrl + '?utm_source=tilda')
    await expect(page.locator('a[href^="/admin"]')).toHaveCount(0)

    for (const path of ['/admin/login', '/Admin/Login', '/api/admin/me', '/api/auth/get-session']) {
      expect((await page.goto(publicOrigin + path))?.status()).toBe(404)
    }
    expect((await page.goto(unknownOrigin + '/admin/login'))?.status()).toBe(404)
    // The desk's QR opened by a member of staff still leads to the guest page.
    await page.goto(adminOrigin + '/spasibo?c=bellarti-winter')
    await expect(page).toHaveURL(publicOrigin + '/spasibo?c=bellarti-winter')

    const login = await signIn(page)
    const sessionHeader = (await login.headersArray()).find(
      ({ name, value }) => name.toLowerCase() === 'set-cookie' && value.includes('session_token=')
    )
    expect(sessionHeader?.value).toMatch(/;\s*HttpOnly/i)
    expect(sessionHeader?.value).not.toMatch(/;\s*Domain=/i)
    expect(await context.cookies(adminOrigin)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ domain: 'admin-wheel.localhost', httpOnly: true }),
      ])
    )
    expect(await context.cookies(publicOrigin)).toEqual([])
    const dashboard = await page.reload()
    expect(dashboard?.headers()['cache-control']).toContain('no-store')
    const me = await page.evaluate(async () => {
      const response = await fetch('/api/admin/me')
      return { status: response.status, cache: response.headers.get('cache-control') }
    })
    expect(me.status).toBe(200)
    expect(me.cache).toContain('no-store')
    expect(dashboard?.headers()['content-security-policy']).toContain('frame-src ' + publicOrigin)
    expect(dashboard?.headers()['content-security-policy']).not.toContain('mc.yandex.ru')

    await page.getByRole('link', { name: 'Акции', exact: true }).click()
    await page.getByRole('button', { name: 'Ссылка и Tilda' }).first().click()
    const share = page.getByRole('dialog', { name: 'Размещение акции' })
    await expect(
      share.getByText(campaignUrl + '?utm_source=tilda_banner', { exact: true })
    ).toBeVisible()
    await share.getByLabel('Где разместить ссылку').selectOption('untagged')
    await expect(share.getByRole('link', { name: 'Открыть' })).toHaveAttribute('href', campaignUrl)
    await share.getByLabel('Где разместить ссылку').selectOption('telegram')
    await expect(
      share.getByText(campaignUrl + '?utm_source=telegram', { exact: true })
    ).toBeVisible()
    await share.getByRole('button', { name: 'Копировать ссылку' }).click()
    await expect(share.getByRole('button', { name: 'Скопировано' })).toBeVisible()
    const cover = share.getByRole('img', { name: 'Обложка опубликованной акции' })
    await expect(cover).toBeVisible()
    await cover.evaluate((img) => (img as HTMLImageElement).decode())
    const [coverFile] = await Promise.all([
      page.waitForEvent('download'),
      share.getByRole('link', { name: 'Скачать обложку' }).click(),
    ])
    expect(coverFile.suggestedFilename()).toBe('ReMe-cover.png')
    expect(await sharp(await coverFile.path()).metadata()).toMatchObject({
      format: 'png',
      width: 1200,
      height: 630,
    })
    if (process.env.E2E_SCREENSHOTS) await coverFile.saveAs('test-results/screenshots/cover.png')
    await capture(page, 'campaign-share')
    await expect(share.getByRole('tab')).toHaveCount(3)
    await share.getByLabel('Где разместить ссылку').selectOption('vk')
    await expect(share.getByRole('link', { name: 'Открыть' })).toHaveAttribute(
      'href',
      campaignUrl + '?utm_source=vk'
    )
    await share.getByRole('tab', { name: 'QR на стойке', exact: true }).click()
    await expect(share.getByRole('img', { name: 'QR-код' })).toBeVisible()
    await expect(
      share.getByText(campaignUrl + '?utm_source=qr_clinic', { exact: true })
    ).toBeVisible()
    for (const format of ['PNG', 'SVG']) {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        share.getByRole('link', { name: new RegExp('Скачать ' + format) }).click(),
      ])
      expect(download.suggestedFilename()).toMatch(new RegExp('\\.' + format.toLowerCase() + '$'))
      expect(await download.failure()).toBeNull()
    }
    await share.getByRole('tab', { name: 'Код для Tilda', exact: true }).click()
    await expect(share.locator('pre')).toContainText(campaignUrl + '?embed=1')
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined })
      document.execCommand = () => false
    })
    await share.getByRole('button', { name: 'Копировать код для T123' }).click()
    await expect(share.getByRole('alert')).toContainText('Выделите код')
    await share.getByRole('button', { name: 'Закрыть диалог' }).click()

    // The Tilda mock-up page is a local tool: a production build neither links nor serves it.
    await page.goto(adminOrigin + '/admin/settings')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Проверка интеграции с Tilda' })).toHaveCount(0)
    await assertZeroAxeViolations(page)
    const mockup = await page.goto(adminOrigin + '/admin/tilda-playground')
    expect(mockup?.status()).toBe(404)

    const adminSpinStatus = await page.evaluate(async () => {
      const response = await fetch('/api/public/campaigns/bellarti-winter/spin', { method: 'POST' })
      return response.status
    })
    expect(adminSpinStatus).toBe(404)

    const crossSurface = await request.post('http://127.0.0.1:3124/api/auth/sign-in/email', {
      headers: { host: new URL(adminOrigin).host, origin: publicOrigin },
      data: {},
    })
    expect(crossSurface.status()).toBe(403)
  })

  test('generated Tilda snippets preserve attribution, resize, and enforce framing rules', async ({
    page,
  }) => {
    const params = { slug, publicOrigin }
    const fixture = await startTildaFixture((host) =>
      host === new URL(tildaOrigin).host
        ? '<a href="' +
          publicOrigin +
          '/?utm_medium=banner">Все акции</a>' +
          buildTildaUtmPassthroughSnippet(publicOrigin) +
          buildTildaInlineSnippet(params)
        : '<iframe title="Колесо" src="' + campaignUrl + '?embed=1"></iframe>'
    )
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.addInitScript(() => {
        if (window.location.hostname !== 'wheel.localhost' || window === window.top) return
        Object.defineProperty(window, 'sessionStorage', {
          get() {
            throw new DOMException('Disabled by the browser', 'SecurityError')
          },
        })
      })
      await page.goto(
        tildaOrigin +
          '/fixture?utm_source=Clinic&yclid=synthetic-click&gclid=CaseSensitive&utm_term=guest%40example.test&private=omitted'
      )
      const rootLink = new URL(
        (await page.getByRole('link', { name: 'Все акции' }).getAttribute('href'))!
      )
      expect(rootLink.searchParams.get('utm_medium')).toBe('banner')
      expect(rootLink.searchParams.get('utm_source')).toBe('clinic')
      expect(rootLink.searchParams.get('yclid')).toBe('synthetic-click')
      const iframe = page.locator('iframe[id^="reme-wheel-"]')
      await expect(iframe).toHaveAttribute(
        'src',
        /embed=1.*utm_source=clinic.*yclid=synthetic-click/
      )
      const inline = page.frameLocator('iframe[id^="reme-wheel-"]')
      await expect(inline.getByRole('heading', { level: 1 })).toBeVisible()
      await expect.poll(() => iframe.evaluate((el) => el.style.height)).not.toBe('680px')

      await expect(page.locator('dialog')).toHaveCount(0)
      await expect(iframe).toHaveAttribute('allow', 'clipboard-write')
      for (const fallback of [
        page.getByRole('link', { name: /на отдельной странице/ }),
        inline.getByRole('link', { name: 'Открыть акцию отдельно' }),
      ]) {
        await expect(fallback).toBeVisible()
        const url = new URL((await fallback.getAttribute('href'))!, publicOrigin)
        expect(Object.fromEntries(url.searchParams)).toEqual({
          utm_source: 'clinic',
          yclid: 'synthetic-click',
          gclid: 'CaseSensitive',
        })
      }

      // The iframe can award a prize even when the embedding browser denies storage access.
      await inline.locator('input[type="tel"]').fill('8 (910) 555-57-92')
      await expect(inline.locator('input[name=name]')).toHaveCount(0)
      await inline.getByRole('checkbox').first().check({ force: true })
      await inline.getByRole('button', { name: /Крутить колесо/ }).click()
      await expect(inline.getByText(/REME-[A-Z0-9]{8}/).first()).toBeVisible({ timeout: 10_000 })

      // The parent owns scrolling. The child may be taller than the visible viewport.
      for (const [width, height] of [
        [360, 640],
        [390, 844],
      ] as const) {
        await page.setViewportSize({ width, height })
        await page.context().clearCookies()
        await page.reload({ waitUntil: 'networkidle' })
        await expect(inline.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(inline.locator('input[type=tel]')).toHaveCSS('font-size', '16px')
        await inline.locator('input[type=tel]').fill('+7910555' + String(width).padStart(4, '0'))
        await inline.getByRole('checkbox').first().check({ force: true })
        await inline.getByRole('button', { name: /Крутить колесо/ }).click()
        await expect(inline.locator('[data-booking]')).toBeInViewport({ ratio: 1, timeout: 10000 })
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
        ).toBe(true)
      }
      await page.setViewportSize({ width: 1440, height: 900 })
      const embedResponse = await page.goto(campaignUrl + '?embed=1')
      expect(embedResponse?.headers()['content-security-policy']).toContain(
        'frame-ancestors ' + tildaOrigin + ';'
      )
      expect(embedResponse?.headers()['x-frame-options']).toBeUndefined()
      // A missing campaign inside the Tilda block shows its notice, not a refused frame.
      const missingEmbed = await page.goto(publicOrigin + '/c/no-such-campaign?embed=1')
      expect(missingEmbed?.status()).toBe(404)
      expect(missingEmbed?.headers()['content-security-policy']).toContain(
        'frame-ancestors ' + tildaOrigin + ';'
      )
      expect(missingEmbed?.headers()['x-frame-options']).toBeUndefined()
      const missingPage = await page.goto(publicOrigin + '/c/no-such-campaign')
      expect(missingPage?.headers()['x-frame-options']).toBe('DENY')

      const campaign = await page.goto(adminOrigin + '/c/' + slug + '?utm_source=staff')
      expect(campaign?.url()).toBe(campaignUrl + '?utm_source=staff')
      expect(campaign?.headers()['x-frame-options']).toBe('DENY')
      expect(campaign?.headers()['content-security-policy']).toContain("frame-ancestors 'none'")

      const deniedFrame = page.waitForEvent('requestfailed', {
        predicate: (req) => req.url() === campaignUrl + '?embed=1',
      })
      await page.goto('http://unlisted.localhost:3125/fixture')
      expect((await deniedFrame).failure()?.errorText).toContain('ERR_BLOCKED_BY_RESPONSE')
    } finally {
      fixture.close()
      fixture.closeAllConnections()
    }
  })

  test('uploads a background and publishes the selected brand illustration', async ({ page }) => {
    await signIn(page)
    await page.getByRole('link', { name: 'Акции', exact: true }).click()
    await page.getByRole('button', { name: 'Новая акция' }).click()
    const create = page.getByRole('dialog', { name: 'Новая акция Re’Me Clinic' })
    await expect(
      create.getByRole('group', { name: 'Оформление акции' }).getByRole('button')
    ).toHaveCount(9)
    await create.getByLabel(/Название акции/).fill('Станция у моря')
    await create.getByRole('button', { name: 'Создать черновик' }).click()
    await page.getByRole('tab', { name: 'Оформление' }).click()
    const themes = page.getByRole('group', { name: 'Оформление акции' }).getByRole('button')
    await expect(themes).toHaveCount(9)
    const library = page.getByRole('region', { name: 'Фон страницы' })
    await library.getByRole('button', { name: 'Мрамор с золотом' }).click()
    await expect(page.getByRole('heading', { name: 'Фирменное оформление Re’Me' })).toBeVisible()
    const [upload] = await Promise.all([
      page.waitForResponse(
        (r) => r.url() === adminOrigin + '/api/admin/media' && r.request().method() === 'POST',
        { timeout: 20_000 }
      ),
      library.getByLabel('Загрузить свой').setInputFiles('public/campaign-art/arch-thumb.webp'),
    ])
    expect(upload.ok()).toBe(true)
    await expect(library.getByRole('button', { name: 'Свой фон', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await expect(page.locator('.campaign-page-root')).toHaveCSS('background-image', /uploads/)
    await library.getByRole('button', { name: 'Без фона' }).click()
    await page.getByRole('button', { name: 'Смартфон', exact: true }).click()
    await library.getByRole('button', { name: 'Свой фон', exact: true }).click()
    await capture(page, 'custom-background')
    const [published] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/publish')),
      page
        .getByRole('button', { name: 'Опубликовать', exact: true })
        .click()
        .then(() =>
          page.getByRole('dialog').getByRole('button', { name: 'Опубликовать акцию' }).click()
        ),
    ])
    expect(published.ok()).toBe(true)
    const { campaign } = await published.json()
    try {
      await page.reload()
      await page.getByRole('tab', { name: 'Оформление' }).click()
      const heading = page.getByRole('heading', { name: 'Фирменное оформление Re’Me' })
      await expect(heading.getByRole('button')).toHaveCount(0)
      await heading.click({ clickCount: 5 })
      await expect(themes).toHaveCount(9)
      await expect(library.locator('img[src^="/campaign-art/"]')).toHaveCount(5)
      await page.getByRole('button', { name: 'Смартфон', exact: true }).click()
      for (const [name, id] of Object.entries({
        'Мрамор с золотом': 'gilt-onyx',
        'Белая магнолия': 'white-magnolia',
        'Жемчуг на шёлке': 'pearls',
      })) {
        await library.getByRole('button', { name }).click()
        await expect(page.locator('.campaign-page-root')).toHaveCSS(
          'background-image',
          new RegExp(`/${id}-portrait\\.webp`)
        )
      }
      await capture(page, 'brand-preview')
      await page.goto(publicOrigin + '/c/' + campaign.live.slug)
      await expectWidePhoto(page.locator('.campaign-page-root'), /uploads/)
      expect(
        (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations
      ).toEqual([])
    } finally {
      // Chromium resolves *.localhost even when the OS resolver used by APIRequestContext cannot.
      await page.goto(adminOrigin + '/admin/campaigns')
      const ended = await page.evaluate(async (id: string) => {
        const response = await fetch('/api/admin/campaigns/' + id + '/end', { method: 'POST' })
        return response.ok
      }, campaign.id)
      expect(ended).toBe(true)
    }
  })

  test('creates, publishes, pauses, resumes, ends, archives and clones a campaign', async ({
    page,
  }, testInfo) => {
    await signIn(page)
    const campaignName = 'Приёмочная акция ' + testInfo.retry
    await page.getByRole('link', { name: 'Акции', exact: true }).click()
    await page.getByRole('button', { name: 'Новая акция' }).click()
    const create = page.getByRole('dialog', { name: 'Новая акция Re’Me Clinic' })
    await create.getByLabel(/Название акции/).fill(campaignName)
    await create.getByRole('button', { name: 'Создать черновик' }).click()
    await expect(page).toHaveURL(/\/admin\/campaigns\/[^/]+\/edit$/)
    await page.getByRole('tab', { name: 'Предложение' }).click()
    const campaignNameInput = page.getByLabel('Название акции (для сотрудников)')
    await campaignNameInput.fill('')
    await page.getByRole('tab', { name: 'Оформление' }).click()
    const publish = page.getByRole('button', { name: 'Опубликовать', exact: true })
    await publish.click()
    await expect(campaignNameInput).toBeFocused()
    await expect(campaignNameInput).toHaveAttribute('aria-invalid', 'true')
    await expect(campaignNameInput).toHaveAccessibleDescription(/от 2 символов/)
    await capture(page, 'campaign-publish-name-error')
    await campaignNameInput.fill(campaignName)
    const advanced = page.getByRole('button', { name: /Расширенные настройки \(адрес ссылки/ })
    await expect(advanced).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByLabel('Короткий адрес страницы')).toHaveCount(0)
    await advanced.click()
    await expect(page.getByLabel('Короткий адрес страницы')).toBeVisible()
    await expect(campaignNameInput).toHaveValue(campaignName)
    await page.getByRole('tab', { name: 'Оформление' }).click()
    const library = page.getByRole('region', { name: 'Фон страницы' })
    // Each theme brings its own photos; «Без фона» is always there.
    const choices = library.locator('button[aria-pressed]')
    await expect(choices).toHaveCount(6)
    await library.getByRole('button', { name: 'Мрамор с золотом' }).click()
    await page.getByRole('button', { name: /Новогодняя хвоя/ }).click()
    await expect(choices).toHaveCount(7)
    // The new theme starts with its own first photo, not with the one of the theme before.
    await expect(library.getByRole('button', { name: 'Ёлочные шары' })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    const preview = page.locator('.campaign-page-root')
    await page.getByRole('button', { name: 'Смартфон', exact: true }).click()
    await expectFirPortrait(preview, 'baubles')
    for (const [name, id] of Object.entries({
      'Бархат и золото': 'velvet',
      'Зимнее стекло': 'winter-glass',
      'Свет свечей': 'candles',
      'Бархатная лента': 'ribbon',
    })) {
      await library.getByRole('button', { name }).click()
      await expectFirPortrait(preview, id)
    }
    await library.getByRole('button', { name: 'Иней на хвое' }).click()
    await expectFirPortrait(preview)
    await page.getByRole('button', { name: 'Десктоп' }).click()
    await expectWidePhoto(preview, /fir\.webp/)
    await page.getByRole('button', { name: 'Смартфон', exact: true }).click()
    await expect(preview.getByRole('img', { name: 'Re’Me Clinic', exact: true })).toHaveAttribute(
      'src',
      '/campaign-art/wordmark-holiday.png'
    )

    const header = page.getByRole('group', { name: 'Заливка шапки' })
    await header.getByRole('button', { name: 'В цвет кнопки' }).click()
    await expect(preview.locator('.campaign-header')).toHaveCSS(
      'background-color',
      'rgb(227, 202, 145)'
    )
    await expect(preview.locator('.holiday-wordmark img')).toHaveCSS('filter', 'none')
    const wheelColors = page.getByRole('region', { name: 'Цвета колеса' })
    await wheelColors.getByText('Цвета колеса', { exact: true }).click()
    const byTheme = wheelColors.getByRole('button', { name: 'По теме' })
    await expect(byTheme).toHaveAttribute('aria-pressed', 'true')
    await wheelColors.getByRole('button', { name: 'Шалфей' }).click()
    await wheelColors.getByRole('button', { name: 'Слива' }).click()
    await expect(preview.locator('path[fill="#5A384E"]').first()).toBeVisible()
    await wheelColors.getByRole('button', { name: 'Вернуть цвета' }).click()
    await expect(byTheme).toBeFocused()
    await expect(byTheme).toHaveAttribute('aria-pressed', 'true')
    await expect(preview.locator('path[fill="#5A384E"]')).toHaveCount(0)
    await wheelColors.getByRole('button', { name: 'Светлый' }).click()
    await expect(preview.locator('[data-wheel-rim]')).toHaveAttribute('data-wheel-rim', 'sculpted')
    for (const [name, value] of Object.entries({
      Насечки: 'notches',
      Бусины: 'pearls',
      Шлифовка: 'brushed',
      Филигрань: 'filigree',
    })) {
      await wheelColors.getByRole('button', { name }).click()
      await expect(preview.locator('[data-wheel-rim]')).toHaveAttribute('data-wheel-rim', value)
    }
    await wheelColors.getByRole('button', { name: 'Шалфей' }).click()

    const draftRequest = page.waitForRequest((request) =>
      request.url().endsWith('/api/admin/campaigns/cover')
    )
    await page.getByRole('button', { name: 'Обложка ссылки и логотип' }).click()
    const card = page.getByRole('img', { name: 'Обложка ссылки из черновика' })
    const visual = (await draftRequest).postDataJSON()
    expect(visual.appearance.rimStyle).toBe('filigree')
    expect(visual.sectors[1].colorHex).toBe('#D9E2D0')
    expect(JSON.stringify(visual)).not.toMatch(
      /weight|stock|issuedCount|phone|staticCode|codePrefix/i
    )
    await expect(card).toBeVisible()
    await card.evaluate((img) => (img as HTMLImageElement).decode())
    const before = await card.getAttribute('src')
    await page.getByLabel('Подпись на картинке').fill('Праздничные подарки в Re’Me Clinic')
    await expect(card).not.toHaveAttribute('src', before!)
    await card.evaluate((img) => (img as HTMLImageElement).decode())
    await card.scrollIntoViewIfNeeded()
    await capture(page, 'draft-cover')
    await publish.click()
    const confirm = page.getByRole('dialog')
    const artwork = confirm.getByRole('group', { name: 'Колесо и фон' })
    await expect(artwork.locator('figure')).toHaveCount(2)
    await expect(artwork).toContainText('Новогодняя хвоя')
    await expect(artwork).toContainText('Шалфей · Филигрань')
    await expect(confirm).toContainText('Как фон → В цвет кнопки')
    await expect(confirm).not.toContainText('Подарок 2 ·')
    const [publication] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/publish')),
      confirm.getByRole('button', { name: 'Опубликовать акцию' }).click(),
    ])
    expect(publication.ok()).toBe(true)
    const { campaign } = (await publication.json()) as { campaign: { live: { slug: string } } }
    const publishedUrl = publicOrigin + '/c/' + campaign.live.slug
    const seasonal = await page.context().newPage()
    await seasonal.goto(publishedUrl)
    await expect(seasonal.locator('.campaign-header')).toHaveCSS(
      'background-color',
      'rgb(227, 202, 145)'
    )
    await expect(seasonal.locator('[data-wheel-rim]')).toHaveAttribute('data-wheel-rim', 'filigree')
    const brand = seasonal.getByRole('img', { name: 'Re’Me Clinic', exact: true })
    await expect(brand).toBeVisible()
    await brand.evaluate((img) => (img as HTMLImageElement).decode())
    for (const [width, height] of [
      [360, 640],
      [390, 844],
      [1440, 900],
    ] as const) {
      await seasonal.setViewportSize({ width, height })
      const root = seasonal.locator('.campaign-page-root')
      if (width < 500) await expectFirPortrait(root)
      else await expectWidePhoto(root, /fir\.webp/)
      await expect(seasonal.locator('.wheel-snow')).toHaveCount(0)
      await capture(seasonal, 'seasonal-campaign', String(width))
    }
    await seasonal.close()

    await page.goto(adminOrigin + '/admin/campaigns')
    const row = page.locator('[data-campaign-row]').filter({
      has: page.getByRole('link', { name: campaignName, exact: true }),
    })
    await expect(row).not.toContainText('Сначала форма')
    await expect(row.getByRole('link', { name: /Аналитика акции/ })).toContainText('Пока нет выдач')
    // Rare row actions live in «Ещё»; the menu returns focus to its button.
    const more = row.getByRole('button', { name: `Ещё действия: ${campaignName}` })
    const rowAction = async (name: string) => {
      await more.click()
      await page.getByRole('menuitem', { name, exact: true }).click()
    }
    const expectMenuItem = async (name: string) => {
      await more.click()
      await expect(page.getByRole('menuitem', { name, exact: true })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(more).toBeFocused()
    }
    await expect(row.getByRole('link', { name: 'Настроить' })).toBeVisible()
    await expect(row.getByRole('button', { name: 'Ссылка и Tilda' })).toBeVisible()

    await rowAction('Поставить на паузу')
    await expect(page.getByText('Акция поставлена на паузу', { exact: true })).toBeVisible()
    await expectMenuItem('Возобновить')
    const patient = await page.context().newPage()
    await patient.goto(publishedUrl)
    await expectWidePhoto(patient.locator('.campaign-page-root'), /fir\.webp/)
    await expect(patient.locator('.campaign-page-root')).toHaveAttribute(
      'data-preset',
      'new-year-fir'
    )
    await expect(patient.getByRole('heading', { name: /Акция на паузе/ })).toBeVisible()
    const logo = patient.locator('.holiday-wordmark img')
    await expect(logo).toBeVisible()
    expect((await logo.boundingBox())!.width).toBeGreaterThan(80)
    await rowAction('В архив')
    await expect(row).toHaveCount(0)
    await page.getByRole('tab', { name: /Архив/ }).click()
    await rowAction('Вернуть и возобновить')
    await expect(row).toHaveCount(0)
    await page.getByRole('tab', { name: /Все/ }).click()
    await expect(page.getByText('Акция возобновлена', { exact: true })).toBeVisible()
    await expectMenuItem('Поставить на паузу')

    await rowAction('Завершить…')
    const end = page.getByRole('dialog', { name: `Завершить акцию «${campaignName}»?` })
    await end.getByRole('button', { name: 'Отмена' }).click()
    await expect(more).toBeFocused()
    await expectMenuItem('Поставить на паузу')
    await rowAction('Завершить…')
    let release!: () => void
    const delayed = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(
      '**/api/admin/campaigns/*/end',
      async (route) => {
        await delayed
        await route.continue()
      },
      { times: 1 }
    )
    await end.getByRole('button', { name: 'Завершить акцию' }).click()
    try {
      await expect(end.getByRole('button', { name: 'Отмена' })).toBeDisabled()
      await expect(end.getByRole('button', { name: 'Закрыть диалог' })).toBeDisabled()
      await page.keyboard.press('Escape')
      await expect(end).toBeVisible()
    } finally {
      release()
    }
    await expect(end).toBeHidden()
    await patient.reload()
    await expect(patient.getByRole('heading', { name: /Акция завершена/ })).toBeVisible()
    await patient.close()

    await rowAction('В архив')
    await expect(row).toHaveCount(0)
    await page.getByRole('tab', { name: /Архив/ }).click()
    await rowAction('Восстановить из архива')
    await page.getByRole('tab', { name: /Все/ }).click()
    const [clone] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/clone')),
      rowAction('Дублировать'),
    ])
    expect(clone.ok()).toBe(true)
    const { campaign: draft } = (await clone.json()) as {
      campaign: { status: string; live: { name: string } }
    }
    expect(draft.status).toBe('DRAFT')
    await expect(page.getByRole('link', { name: draft.live.name, exact: true })).toBeVisible()
  })
})
