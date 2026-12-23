import { describe, expect, it } from 'vitest'
import { extractApiErrorMessage } from '../../app/composables/useStaffAuth'
import { validateCampaignConfig } from '../../shared/domain/campaign-validation'
import {
  describeIssueRu,
  editorIssueAt,
  editorIssueFromValidation,
  editorIssueFromZod,
  parseEditorPath,
  type FieldIssueLike,
} from '../../shared/domain/field-errors'
import { createStaffSchema } from '../../shared/schemas/admin'
import {
  buildDefaultAppearance,
  buildDefaultLegal,
  buildDefaultResult,
  buildStarterSectors,
  campaignEditorPayloadSchema,
  defaultFormFields,
  type CampaignEditorPayload,
} from '../../shared/schemas/campaign'
import { formatZodErrorRu, zodIssueDetails } from '../../server/utils/errors'

const CYRILLIC = /[А-Яа-яЁё]/
const ZOD_ENGLISH = /Too small|Too big|Invalid|expected/i

function payload(): CampaignEditorPayload {
  return {
    name: 'BELLARTI Декабрь',
    slug: 'bellarti-winter',
    isGuaranteedPrize: true,
    startsAtDate: '2026-12-01',
    endsAtDate: '2026-12-31',
    showCountdown: true,
    exhaustedSectorMode: 'MARK_DEPLETED',
    cooldownMode: 'INDEPENDENT',
    cooldownDays: null,
    validityMode: 'RELATIVE_DAYS',
    validityFixedDate: null,
    validityRelativeDays: 14,
    redemptionHardCutoffDate: null,
    themePreset: 'brandbook-olive',
    appearance: buildDefaultAppearance('brandbook-olive'),
    form: { fields: defaultFormFields() },
    legal: buildDefaultLegal(),
    result: buildDefaultResult(),
    sectors: buildStarterSectors('brandbook-olive'),
  }
}

describe('Russian error messages: no library English reaches staff', () => {
  it('links missing gift valuation directly to the correct prize without editing its name', () => {
    const issue = editorIssueAt(
      'SERVER',
      ['sectors', 2, 'valuationRub'],
      'campaign',
      'Укажите стоимость.',
      () => 'Массаж → СПА'
    )
    expect(issue).toMatchObject({
      sectorIndex: 2,
      target: 'sectors.valuationRub',
      tab: 'sectors',
      place: '«Массаж → СПА» · Оценочная стоимость',
    })
  })

  const broken: Array<[string, (p: CampaignEditorPayload) => void, RegExp]> = [
    [
      'legal URL',
      (p) => (p.legal.privacyPolicyUrl = 'политика'),
      /^Предложение → Ссылка на политику конфиденциальности: укажите полную ссылку/,
    ],
    ['empty prize label', (p) => (p.sectors[1]!.shortLabel = ''), /^Подарки → подарок 2 → Надпись/],
    ['empty headline', (p) => (p.appearance.headline = ''), /^Предложение → Заголовок страницы/],
    [
      'zero cooldown',
      (p) => (p.cooldownDays = 0),
      /^Предложение → Пауза между акциями: укажите число/,
    ],
    [
      'empty field label',
      (p) => (p.form.fields[2]!.label = ''),
      /^Предложение → поле анкеты 3 → Название поля/,
    ],
    ['long CTA', (p) => (p.appearance.ctaLabel = 'к'.repeat(61)), /до 60 символов/],
  ]

  it.each(broken)(
    '%s: the server message names the tab and the field in Russian',
    (_, breakIt, expected) => {
      const p = payload()
      breakIt(p)
      const parsed = campaignEditorPayloadSchema.safeParse(p)
      expect(parsed.success).toBe(false)
      const message = formatZodErrorRu(parsed.error!, 'editor')
      expect(message).toMatch(CYRILLIC)
      expect(message).not.toMatch(ZOD_ENGLISH)
      expect(message).toMatch(expected)
    }
  )

  it('every schema issue of a badly broken payload has a Russian text and a place', () => {
    const p = payload()
    p.name = ''
    p.slug = 'Не адрес'
    p.legal.pdnConsentUrl = 'x'
    p.legal.rulesUrl = 'y'
    p.result.resultHeadline = ''
    p.sectors[0]!.weight = -1
    p.sectors[0]!.stockCap = 0
    const parsed = campaignEditorPayloadSchema.safeParse(p)
    expect(parsed.success).toBe(false)
    for (const issue of parsed.error!.issues) {
      const editorIssue = editorIssueFromZod(issue as FieldIssueLike)
      expect(editorIssue.text).toMatch(CYRILLIC)
      expect(editorIssue.text).not.toMatch(ZOD_ENGLISH)
      expect(editorIssue.target, issue.path.join('.')).toBeTruthy()
    }
  })

  it('zodIssueDetails in editor scope keeps field text separate so the editor never doubles paths', () => {
    const p = payload()
    p.sectors[1]!.shortLabel = ''
    const parsed = campaignEditorPayloadSchema.safeParse(p)
    expect(parsed.success).toBe(false)
    const detail = zodIssueDetails(parsed.error!, 'editor')[0]!
    expect(detail.path).toBe('sectors.1.shortLabel')
    expect(detail.message).toBe('Укажите надпись на колесе.')
    const issue = editorIssueAt('SERVER', parseEditorPath(detail.path), 'campaign', detail.message)
    expect(issue.text).toBe('Укажите надпись на колесе.')
    expect(issue.summary).toBe(
      'Подарки → подарок 2 → Надпись на колесе: укажите надпись на колесе.'
    )
  })

  it('smaller admin forms get a label and a Russian sentence', () => {
    const parsed = createStaffSchema.safeParse({
      name: 'Анна',
      email: 'anna@example.ru',
      role: 'nope',
      password: 'длинный пароль 1',
    })
    expect(parsed.success).toBe(false)
    expect(formatZodErrorRu(parsed.error!)).toBe('Роль: выберите вариант из списка.')
  })

  it.each([
    [{ code: 'too_small', origin: 'string', minimum: 1 }, 'Заполните поле.'],
    [{ code: 'too_small', origin: 'string', minimum: 21 }, 'Нужно не меньше 21 символа.'],
    [{ code: 'too_big', origin: 'string', maximum: 80 }, 'Не длиннее 80 символов.'],
    [{ code: 'too_big', origin: 'number', maximum: 365 }, 'Укажите число не больше 365.'],
    [{ code: 'invalid_format', format: 'email' }, 'Проверьте адрес почты.'],
    [{ code: 'invalid_type', expected: 'number' }, 'Укажите число.'],
  ])('describes %o in Russian', (shape, expected) => {
    const issue = { path: ['value'], message: 'Too small', ...shape } as FieldIssueLike
    expect(describeIssueRu(issue)).toBe(expected)
  })
})

describe('Readiness issues point at their field', () => {
  it('a zero-weight prize opens that prize and its weight', () => {
    const p = payload()
    p.sectors[2]!.weight = 0
    const issue = validateCampaignConfig(p).issues.find((i) => i.code === 'ZERO_WEIGHT_ACTIVE')!
    expect(issue).toMatchObject({ field: 'sectors.weight', sectorIndex: 2 })
    expect(issue.message.startsWith(`Подарок «${p.sectors[2]!.shortLabel}»:`)).toBe(true)
    const editorIssue = editorIssueFromValidation(issue, (i) => p.sectors[i]?.shortLabel)
    expect(editorIssue).toMatchObject({ tab: 'sectors', target: 'sectors.weight', sectorIndex: 2 })
    expect(editorIssue.text).toBe('Укажите вес от 1 до 9999.')
  })

  it('a broken legal link names the exact link', () => {
    const p = payload()
    p.legal.privacyPolicyUrl = 'javascript:alert(1)'
    const issue = validateCampaignConfig(p).issues.find((i) => i.code === 'MISSING_LEGAL_URLS')!
    expect(issue.field).toBe('legal.privacyPolicyUrl')
    expect(issue.message).toContain('политику конфиденциальности')
  })
})

describe('Staff-facing API errors', () => {
  it.each([
    [{ data: { error: { message: 'Акция не найдена.' } } }, 'Акция не найдена.'],
    [
      { data: { message: 'Invalid email or password', code: 'INVALID_EMAIL_OR_PASSWORD' } },
      'Неверная рабочая почта или пароль.',
    ],
    [
      { statusCode: 429, data: { message: 'Too many requests' } },
      'Слишком много попыток. Повторите чуть позже.',
    ],
    [{ data: { message: 'Internal Server Error' } }, 'Запасной текст'],
    [new Error('fetch failed'), 'Запасной текст'],
  ])('%o → %s', (err, expected) => {
    expect(extractApiErrorMessage(err, 'Запасной текст')).toBe(expected)
  })
})
