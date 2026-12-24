import { expect, test } from '@playwright/test'
import { assertNoHorizontalOverflow, assertZeroAxeViolations } from './a11y'
import { capture } from './capture'
import { signIn } from './sign-in'

test('a marketer links answers to gifts, a guest answers three questions and gets the one that suits her', async ({
  page,
  baseURL,
  browser,
}, info) => {
  test.skip(!!process.env.E2E_BASE_URL, 'Local campaigns only')
  test.setTimeout(90_000)
  const project = info.project.name
  const { width, height } = page.viewportSize()!
  const slug = `finder-${width}-${info.retry}`

  const staff = await browser.newContext({ ...info.project.use, baseURL })
  const desk = await staff.newPage()
  let endpoint = ''
  try {
    expect((await signIn(desk.request, baseURL!)).ok()).toBe(true)
    const created = await desk.request.post('/api/admin/campaigns', {
      headers: { origin: baseURL! },
      data: { slug, mechanic: 'wheel', name: 'Подбор подарка' },
    })
    const { campaign } = await created.json()
    endpoint = `/api/admin/campaigns/${campaign.id}`
    await desk.goto(`/admin/campaigns/${campaign.id}/edit`, { waitUntil: 'networkidle' })
    const settings = desk.getByRole('region', { name: 'Настройки акции' })

    await settings.getByRole('button', { name: 'Подбор', exact: true }).click()
    await expect(settings.getByText('Первый шаг', { exact: true })).toHaveCount(0)
    await expect(settings.getByRole('switch', { name: 'Вторая попытка' })).toHaveCount(0)
    const second = settings.getByRole('button', { name: /Что вам ближе\?/ })
    await second.click()
    await settings.getByLabel('Текст вопроса').fill('Как любите отдыхать?')
    await settings.getByLabel('Ответ 3', { exact: true }).fill('')
    const links = settings.getByRole('group', { name: 'Подарки для ответа 3' })
    await expect(links.getByRole('button', { name: /Morpheus8/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    await assertNoHorizontalOverflow(desk)
    await assertZeroAxeViolations(desk)
    await capture(desk, 'quiz-editor', project)

    // An answer without words is found from the publish button and opens at its field.
    await desk.getByRole('button', { name: 'Опубликовать', exact: true }).first().click()
    await expect(settings.getByLabel('Ответ 3', { exact: true })).toBeFocused()
    await expect(settings.getByText('Напишите ответ или удалите его.')).toBeVisible()
    await settings.getByLabel('Ответ 3', { exact: true }).fill('Попробовать новое')
    await links.getByRole('button', { name: /Массаж/ }).click()
    await links.getByRole('button', { name: /Morpheus8/ }).click()

    await desk.getByRole('tab', { name: /Подарки/ }).click()
    await expect(settings.getByLabel(/^Вес подарка/)).toHaveCount(0)
    await assertZeroAxeViolations(desk)
    await desk.getByRole('button', { name: 'Опубликовать', exact: true }).first().click()
    await desk
      .getByRole('dialog')
      .getByRole('button', { name: /Опубликовать/ })
      .click()
    await expect(desk.getByRole('dialog', { name: 'Акция опубликована' })).toBeVisible()

    const html = await (await page.request.get('/c/' + slug)).text()
    expect(html).toContain('Как любите отдыхать?')
    expect(html).not.toContain('quizAnswers')

    await page.goto('/c/' + slug, { waitUntil: 'networkidle' })
    const question = page.getByRole('heading', { level: 2 })
    const answer = (name: string) => page.getByRole('button', { name, exact: true })
    await expect(question).toHaveText('Чего вам сейчас хочется?')
    // Every answer to the first question is on the first screen.
    if (height > 600) await expect(answer('Попробовать что-то новое')).toBeInViewport({ ratio: 1 })
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    await capture(page, 'quiz-question', project)

    await answer('Порадовать кожу уходом').click()
    await expect(question).toHaveText('Как любите отдыхать?')
    await expect(question).toBeFocused()
    // The way back keeps the answer and lets the guest change it, with the keyboard too.
    await page.getByRole('button', { name: 'Назад' }).click()
    await expect(answer('Порадовать кожу уходом')).toHaveAttribute('aria-pressed', 'true')
    await answer('Отдохнуть и выдохнуть').press('Enter')
    // A double tap answers one question, not the next one under the same finger.
    await answer('Попробовать новое').dblclick()
    await expect(question).toHaveText('Когда хотели бы прийти?')
    await assertZeroAxeViolations(page)
    const reserved = page.waitForResponse((r) => r.url().endsWith('/attempt') && r.ok())
    await answer('На этой неделе').click()
    await reserved

    // «Массаж» suits all three answers.
    const gift = page.getByRole('heading', { level: 1 })
    await expect(gift).toContainText('Массаж')
    await expect(page.getByText('Подобрали для вас')).toBeVisible()
    await assertNoHorizontalOverflow(page)
    await assertZeroAxeViolations(page)
    await capture(page, 'quiz-gift', project)

    // A reload keeps the gift that is waiting for the phone.
    await page.reload({ waitUntil: 'networkidle' })
    await expect(gift).toContainText('Массаж')
    await page
      .getByLabel('Телефон для сертификата')
      .fill('+7900' + String(6650005 + width * 10 + info.retry))
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Получить сертификат' }).click()
    const ticket = page.getByRole('article')
    await expect(ticket).toContainText('REME-')
    await expect(ticket).toContainText('Массаж')
    await assertZeroAxeViolations(page)
  } finally {
    // The address without a path leads to the newest open campaign: leave the seeded one there.
    if (endpoint) await desk.request.post(endpoint + '/end', { headers: { origin: baseURL! } })
    await staff.close()
  }
})
