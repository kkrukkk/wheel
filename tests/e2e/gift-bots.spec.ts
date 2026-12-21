import { createHash } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'
import { signIn } from './sign-in'
import { startTildaFixture } from './tilda-fixture'
import { buildTildaInlineSnippet } from '../../shared/domain/tilda'

function consentCallback(telegram: boolean, user: number, start: string) {
  const payload = 'gift:accept:' + createHash('sha256').update(start).digest('base64url')
  return telegram
    ? {
        callback_query: {
          id: 'received',
          from: { id: user, is_bot: false },
          message: { chat: { id: user, type: 'private' } },
          data: payload,
        },
      }
    : {
        update_type: 'message_callback',
        callback: { callback_id: 'received', user: { user_id: user }, payload },
        message: { recipient: { chat_type: 'dialog' } },
      }
}

test('guest can choose a bot, then recover the same individual code with or without a phone', async ({
  page,
  context,
  baseURL,
}, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Uses isolated guest bots only')
  test.slow()
  const width = page.viewportSize()!.width
  const headers = { origin: baseURL! }
  const api = page.request
  const slug = 'bots-' + width + '-' + info.repeatEachIndex + '-' + info.retry
  expect((await signIn(api, baseURL!)).ok()).toBe(true)
  const created = await api.post('/api/admin/campaigns', {
    headers,
    data: { slug, name: 'Боты ' + width },
  })
  const { campaign } = await created.json()
  const endpoint = '/api/admin/campaigns/' + campaign.id
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/admin/campaigns/' + campaign.id + '/edit', { waitUntil: 'networkidle' })
    const method = page.getByRole('group', { name: 'Как получить подарок' })
    const phone = method.getByRole('button', { name: 'По телефону' })
    const messengers = method.getByRole('button', { name: 'Telegram и MAX' })
    await expect(method.getByRole('button')).toHaveCount(2)
    await expect(phone).toHaveAttribute('aria-pressed', 'true')
    await messengers.click()
    await expect(messengers).toHaveAttribute('aria-pressed', 'true')
    await expect(phone).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByRole('switch', { name: /Запрашивать номер в боте/ })).toBeChecked()
    const withPhone = width === 1440
    if (!withPhone) await page.getByRole('switch', { name: /Запрашивать номер в боте/ }).click()
    await assertNoHorizontalOverflow(page)
    if (process.env.BOT_SHOTS)
      await page.screenshot({ path: process.env.BOT_SHOTS + '/editor' + width + '.png' })
    const publish = page.getByRole('button', { name: 'Опубликовать', exact: true })
    await publish.click()
    await page.getByRole('dialog').getByRole('button', { name: 'Опубликовать акцию' }).click()
    await expect
      .poll(async () => (await (await api.get(endpoint)).json()).campaign.status)
      .toBe('ACTIVE')
    await context.route(/^https:\/\/(t\.me|max\.ru)\//, (route) =>
      route.fulfill({ body: 'Test chat' })
    )
    await page.goto('/c/' + slug, { waitUntil: 'networkidle' })
    await expect(page.locator('[name=phone]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Крутить колесо' }).click()
    const tg = page.getByRole('button', { name: 'Продолжить в Telegram' })
    await expect(tg).toBeVisible()
    await expect(page.getByRole('button', { name: 'Продолжить в MAX' })).toBeVisible()
    // Detailed instructions stay inside the chat.
    await expect(page.getByText(/Запустите бота/)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Получить по телефону' })).toHaveCount(0)
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    if (process.env.BOT_SHOTS)
      await page.screenshot({ path: process.env.BOT_SHOTS + '/claim' + width + '.png' })
    if (width === 360) {
      await page.route(
        '**/gift-link',
        (route) =>
          route.fulfill({
            status: 409,
            json: { error: { code: 'HOLD_EXPIRED', message: 'Бронь истекла. Попробуйте снова.' } },
          }),
        { times: 1 }
      )
      await tg.click()
      await expect(page.getByRole('alert')).toContainText('Бронь истекла')
      await page.getByRole('button', { name: 'Крутить колесо' }).click()
      await expect(tg).toBeVisible()
    }
    const telegram = width !== 390
    const [response] = await Promise.all([
      page.waitForResponse('**/gift-link'),
      (telegram ? tg : page.getByRole('button', { name: 'Продолжить в MAX' })).click(),
    ])
    expect(response.ok()).toBe(true)
    const url = new URL((await response.json()).url)
    expect(url.host).toBe(telegram ? 't.me' : 'max.ru')
    const payload = url.searchParams.get('start')
    expect(payload).toMatch(/^[a-zA-Z0-9_-]{32}$/)
    const hook = '/hooks/gifts/' + (telegram ? 'telegram' : 'max')
    const data = telegram
      ? {
          message: {
            from: { id: width, is_bot: false },
            chat: { id: width, type: 'private' },
            text: '/start ' + payload,
          },
        }
      : { update_type: 'bot_started', user: { user_id: width }, payload }
    expect((await api.post(hook, { data })).status()).toBe(403)
    const auth = telegram
      ? { 'X-Telegram-Bot-Api-Secret-Token': 't'.repeat(40) }
      : { 'X-Max-Bot-Api-Secret': 'm'.repeat(40) }
    for (let i = 0; i < 2; i++)
      expect((await api.post(hook, { headers: auth, data })).ok()).toBe(true)
    expect((await (await api.get(endpoint)).json()).campaign.spinsCount).toBe(0)
    expect(
      (
        await api.post(hook, { headers: auth, data: consentCallback(telegram, width, payload!) })
      ).ok()
    ).toBe(true)
    if (withPhone) {
      expect((await (await api.get(endpoint)).json()).campaign.spinsCount).toBe(0)
      const contact = {
        message: {
          from: { id: width, is_bot: false },
          chat: { id: width, type: 'private' },
          contact: { phone_number: '+79163001230', user_id: width },
        },
      }
      expect((await api.post(hook, { headers: auth, data: contact })).ok()).toBe(true)
    }
    // A reload or a new spin replaces the hold cookie; the chat cookie still finds the gift.
    await context.clearCookies({ name: /^reme_hold_/ })
    await page.reload()
    await expect(page.getByRole('article')).toContainText(/REME-/)
    // A number shared in a chat may belong to whoever opened a forwarded link: no reminder calls.
    await expect(page.getByRole('button', { name: /Напомнить/ })).toHaveCount(0)
    await assertZeroAxeViolations(page)
    expect((await (await api.get(endpoint)).json()).campaign.spinsCount).toBe(1)
  } finally {
    await api.post(endpoint + '/end', { headers })
  }
})

test('a chat cookie recovers only a chat gift, and the embedded guest sees it on return without a reload', async ({
  page,
  context,
  baseURL,
}, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Uses isolated guest bots only')
  test.slow()
  const width = page.viewportSize()!.width
  const headers = { origin: baseURL! }
  const api = page.request
  expect((await signIn(api, baseURL!)).ok()).toBe(true)
  const slug = 'chat-' + width + '-' + info.repeatEachIndex + '-' + info.retry
  const created = await api.post('/api/admin/campaigns', {
    headers,
    data: { slug, name: 'Чат ' + width },
  })
  const { campaign } = await created.json()
  const endpoint = '/api/admin/campaigns/' + campaign.id
  const draft = campaign.editor
  Object.assign(draft.appearance, {
    giftMethod: 'messengers',
    botPhoneRequired: false,
    pageLayout: 'spin_first',
    compareLayouts: false,
  })
  const saved = await api.patch(endpoint, { headers, data: draft })
  expect(saved.ok()).toBe(true)
  const { editRevision } = (await saved.json()).campaign.editor
  expect((await api.post(endpoint + '/publish', { headers, data: { editRevision } })).ok()).toBe(
    true
  )
  const publicApi = '/api/public/campaigns/' + slug
  try {
    const { revision } = await (await api.get(publicApi)).json()
    // 1. The messenger mode has no phone path, and an opened chat link alone recovers nothing.
    const prize = await (
      await api.post(publicApi + '/attempt', { headers, data: { action: 'draw', revision } })
    ).json()
    const selection = { sectorId: prize.winningSectorId, respun: false }
    const link = await api.post(publicApi + '/gift-link', {
      headers,
      data: { channel: 'telegram', revision, pdnConsent: true, selection },
    })
    expect(link.ok()).toBe(true)
    const byPhone = await api.post(publicApi + '/spin', {
      headers,
      data: {
        revision,
        selection,
        idempotencyKey: 'chat-phone-' + width + '-' + Date.now(),
        phone: '+7916400' + String(width).padStart(4, '0'),
        pdnConsent: true,
      },
    })
    expect(byPhone.ok()).toBe(false)
    await context.clearCookies({ name: /^reme_(hold|rec)_/ })
    expect((await context.cookies()).some(({ name }) => name.startsWith('reme_chat_'))).toBe(true)
    expect((await api.post(publicApi + '/recovery', { headers })).status()).toBe(204)

    // 2. The Tilda inline block: claim in Telegram, come back to the tab, see the certificate.
    await context.clearCookies({ name: /^reme_/ })
    await context.route(/^https:\/\/t\.me\//, (route) => route.fulfill({ body: 'Test chat' }))
    const fixture = await startTildaFixture(
      () =>
        '<main><h1 style="margin:0;height:200px">Клиника</h1>' +
        buildTildaInlineSnippet({ publicOrigin: baseURL!, slug }) +
        '</main>'
    )
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto('http://127.0.0.1:3125/inline', { waitUntil: 'networkidle' })
      const frame = page.frameLocator('iframe[id^="reme-wheel-"]')
      await frame.getByRole('button', { name: 'Крутить колесо' }).click()
      await expect(frame.getByRole('checkbox')).toHaveCount(0)
      const [response] = await Promise.all([
        page.waitForResponse('**/gift-link'),
        frame.getByRole('button', { name: 'Продолжить в Telegram' }).click(),
      ])
      expect(response.ok()).toBe(true)
      const start = new URL((await response.json()).url).searchParams.get('start')
      const returnFromChat = () =>
        page
          .frames()
          .find((f) => f.url().includes('/c/' + slug))!
          .evaluate(() => window.dispatchEvent(new Event('focus')))
      // The messenger can return focus before its webhook arrives.
      const earlyReturn = width === 390
      if (earlyReturn) {
        const empty = page.waitForResponse('**/recovery')
        await returnFromChat()
        const pending = await empty
        expect(pending.status()).toBe(204)
        expect(await pending.headerValue('retry-after')).toBe('3')
        // The webhook is still in flight at the first scheduled retry.
        const retry = await page.waitForResponse('**/recovery')
        expect(retry.status()).toBe(204)
        expect(await retry.headerValue('retry-after')).toBe('3')
      }
      const guest = 7000 + width
      const hook = await api.post('/hooks/gifts/telegram', {
        headers: { 'X-Telegram-Bot-Api-Secret-Token': 't'.repeat(40) },
        data: {
          message: {
            from: { id: guest, is_bot: false },
            chat: { id: guest, type: 'private' },
            text: '/start ' + start,
          },
        },
      })
      expect(hook.ok()).toBe(true)
      expect(
        (
          await api.post('/hooks/gifts/telegram', {
            headers: { 'X-Telegram-Bot-Api-Secret-Token': 't'.repeat(40) },
            data: consentCallback(true, guest, start!),
          })
        ).ok()
      ).toBe(true)
      if (!earlyReturn) await returnFromChat()
      else expect((await page.waitForResponse('**/recovery')).status()).toBe(200)
      await expect(frame.getByRole('article')).toContainText(/REME-/)
    } finally {
      fixture.close()
    }
  } finally {
    await api.post(endpoint + '/end', { headers })
  }
})
