import { changeMechanic } from '../../shared/domain/mechanic'
import { campaignPreview, campaignPreviewSectors } from '../../app/utils/campaignPreview'
import { describe, expect, it } from 'vitest'
import {
  appearanceConfigSchema,
  buildDefaultAppearance,
  buildDefaultLegal,
  buildDefaultResult,
  buildStarterSectors,
  defaultFormFields,
  formConfigSchema,
  resultConfigSchema,
  resultOverrideSchema,
  type CampaignEditorPayload,
} from '../../shared/schemas/campaign'
import { validateCampaignConfig } from '../../shared/domain/campaign-validation'
import {
  neutralizeSpreadsheetFormula,
  serializeFormulaSafeCsv,
} from '../../shared/domain/export-safety'
import {
  computeEntitlementExpiryMs,
  formatCampaignCountdownMsk,
  formatMskDateRu,
  formatMskDateTimeRu,
  mskDateEndInclusiveMs,
  parseRuOrIsoDateToYmd,
} from '../../shared/domain/msk'
import {
  formatPhoneDisplay,
  formatPhoneInputLive,
  normalizePhoneToE164,
} from '../../shared/domain/phone'
import { buildSqnsBookingUrl, isSqnsUrl } from '../../shared/domain/sqns'

function buildValidCampaignPayload(): CampaignEditorPayload {
  return {
    name: 'BELLARTI Декабрь',
    slug: 'bellarti-winter',
    isGuaranteedPrize: true,
    startsAtDate: '2099-12-01',
    endsAtDate: '2099-12-31',
    showCountdown: true,
    exhaustedSectorMode: 'MARK_DEPLETED',
    cooldownMode: 'INDEPENDENT',
    cooldownDays: null,
    validityMode: 'FIXED_DATE',
    validityFixedDate: '2099-12-31',
    validityRelativeDays: 14,
    redemptionHardCutoffDate: null,
    themePreset: 'brandbook-olive',
    appearance: buildDefaultAppearance('brandbook-olive'),
    form: { fields: defaultFormFields() },
    legal: {
      ...buildDefaultLegal(),
      pdnDocument: 'Test consent',
      privacyDocument: 'Test privacy',
    },
    result: buildDefaultResult(),
    sectors: buildStarterSectors('brandbook-olive'),
  }
}

it('previews exhausted stock on a two-prize draft without mutating either gift', () => {
  const draft = buildValidCampaignPayload()
  draft.sectors = draft.sectors.slice(0, 2)
  const preview = campaignPreview(draft, 'example', 'DRAFT', campaignPreviewSectors(draft, true))
  expect(preview.sectors.map((s) => s.isDepleted)).toEqual([false, true])
  expect(campaignPreview(draft, 'example', 'DRAFT').sectors.every((s) => !s.isDepleted)).toBe(true)
})

describe('Phone normalization (INV-4.1, AT-06)', () => {
  it('normalizes pasted, formatted, 8-, 7-, +7-, and bare 10-digit RU numbers to canonical E.164', () => {
    expect(normalizePhoneToE164('+79000000099')).toBe('+79000000099')
    expect(normalizePhoneToE164('89000000099')).toBe('+79000000099')
    expect(normalizePhoneToE164('8 (900) 000-00-99')).toBe('+79000000099')
    expect(normalizePhoneToE164('9000000099')).toBe('+79000000099')
    expect(normalizePhoneToE164('+7 (999) 123-45-67')).toBe('+79991234567')
    expect(formatPhoneDisplay('+79991234567')).toBe('+7 (999) 123-45-67')
    expect(formatPhoneInputLive('8 (900) 000-00-99')).toBe('+7 (900) 000-00-99')
    expect(normalizePhoneToE164('12345')).toBeNull()
  })

  it('supports valid international E.164 fallback', () => {
    expect(normalizePhoneToE164('+447911123456')).toBe('+447911123456')
    expect(normalizePhoneToE164('+85261234567')).toBe('+85261234567')
    expect(formatPhoneInputLive('+447911123456')).toBe('+447911123456')
    expect(formatPhoneInputLive('+123456789012345')).toBe('+123456789012345')
  })

  it.each([
    '+790000068421',
    '+7 (812) 123-45-678',
    '+789991234567',
    '+781212345678',
    '+4479111234567890',
  ])('rejects an overlong edit without accepting a truncated number %s', (raw) => {
    expect(formatPhoneInputLive(raw)).toBeNull()
    expect(normalizePhoneToE164(raw)).toBeNull()
  })

  it('preserves 10-digit 8xx numbers and allows Backspace at 3 digits', () => {
    expect(formatPhoneInputLive('8121234567')).toBe('+7 (812) 123-45-67')
    expect(formatPhoneInputLive('+7 (999')).toBe('+7 (999')
    expect(formatPhoneInputLive('+7 (999)')).toBe('+7 (999')
    expect(formatPhoneInputLive('+7 (999) 1')).toBe('+7 (999) 1')
  })
})

describe('Spreadsheet formula neutralization & CSV safety (ADR-007)', () => {
  it('neutralizes leading formula triggers and adds UTF-8 BOM', () => {
    expect(neutralizeSpreadsheetFormula("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0")
    expect(neutralizeSpreadsheetFormula('+79991234567')).toBe("'+79991234567")
    expect(neutralizeSpreadsheetFormula('-2+3')).toBe("'-2+3")
    expect(neutralizeSpreadsheetFormula('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)")
    expect(neutralizeSpreadsheetFormula('\t=1+1')).toBe("'\t=1+1")
    expect(neutralizeSpreadsheetFormula('\r=2+2')).toBe("'\n=2+2")
    expect(neutralizeSpreadsheetFormula('\r\n=2+2')).toBe("'\n=2+2")
    expect(neutralizeSpreadsheetFormula('\n=2+2')).toBe("'\n=2+2")
    expect(neutralizeSpreadsheetFormula('Анна Соколова')).toBe('Анна Соколова')

    const { csv, rowCount } = serializeFormulaSafeCsv(
      ['Имя', 'Телефон'],
      [["=CMD|' /C calc'!A0", '+79991234567']]
    )
    expect(rowCount).toBe(1)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain("'=CMD|' /C calc'!A0")
    expect(csv).toContain("'+79991234567")
  })
})

describe('MSK helpers & SQNS post-hash UTM preservation', () => {
  it('parses RU/ISO dates and formats MSK inclusive timestamps cleanly', () => {
    expect(parseRuOrIsoDateToYmd('14.12.2026')).toBe('2026-12-14')
    expect(parseRuOrIsoDateToYmd('2026-12-14')).toBe('2026-12-14')
    expect(parseRuOrIsoDateToYmd('31.02.2026')).toBeNull()

    const endMs = mskDateEndInclusiveMs('2026-12-14')
    expect(formatMskDateRu(endMs)).toBe('14.12.2026')
    expect(formatMskDateTimeRu(endMs)).toBe('14.12.2026, 23:59 МСК')
    expect(
      computeEntitlementExpiryMs({
        validityMode: 'FIXED_DATE',
        validityFixedDate: '2026-12-14',
      })
    ).toBe(endMs)
  })

  it('preserves post-hash utm_source for SQNS deep links and rejects javascript: URLs', () => {
    expect(
      buildSqnsBookingUrl(
        'https://app3.sqns.ru/booking/booking?orgid=demo#/combo/99',
        'bellarti-winter'
      )
    ).toBe(
      'https://app3.sqns.ru/booking/booking?orgid=demo#/combo/99?utm_source=wheel_bellarti-winter'
    )

    expect(buildSqnsBookingUrl('javascript:alert(1)', 'bellarti')).toBe('https://sqns.ru/')
  })

  it('restricts booking links to HTTPS on SQNS', () => {
    for (const url of [
      'https://sqns.ru.other.org',
      'https://sqns.ru@other.ru',
      'http://app3.sqns.ru',
    ])
      expect(isSqnsUrl(url)).toBe(false)
  })
})

describe('Campaign countdown in the page header', () => {
  it('names the end date in words and says it is the campaign that ends', () => {
    const endsAt = mskDateEndInclusiveMs('2027-03-05')
    expect(formatCampaignCountdownMsk(endsAt, endsAt - 10 * 86_400_000)).toBe('Акция до 5 марта')
    expect(formatCampaignCountdownMsk(endsAt, endsAt - 2 * 3_600_000)).toBe('Осталось 2 ч 0 мин')
  })
})

describe('Campaign publish & live-edit validator (AT-03, AT-09, INV-8.2, INV-10.3)', () => {
  it.each(['FIXED_DATE', 'RELATIVE_DAYS'] as const)(
    'checks %s against the whole issue window in Moscow',
    (mode) => {
      const p = buildValidCampaignPayload()
      p.validityMode = mode
      const field = mode === 'FIXED_DATE' ? 'validityFixedDate' : 'redemptionHardCutoffDate'
      p[field] = '2026-12-14'
      p.startsAtDate = null
      p.endsAtDate = null
      const end = mskDateEndInclusiveMs('2026-12-14')
      const check = (nowMs: number) => validateCampaignConfig(p, { nowMs })
      expect(check(end).ready).toBe(true)
      expect(check(end + 1).issues).toContainEqual(
        expect.objectContaining({ field, code: 'CERTIFICATE_EXPIRES_TOO_EARLY' })
      )
      p.endsAtDate = '2026-12-15'
      expect(check(end).ready).toBe(false)
      p.endsAtDate = null
      p.startsAtDate = '2026-12-15'
      expect(check(end).ready).toBe(false)
      p[field] = '2027-02-31'
      expect(check(end).ready).toBe(false)
    }
  )

  it('passes on a valid ReMe starter campaign', () => {
    const res = validateCampaignConfig(buildValidCampaignPayload())
    expect(res.ready).toBe(true)
    expect(res.issues).toHaveLength(0)
  })

  it('prevents explicit promises that the draw cannot satisfy and contradictory numeric labels', () => {
    const payload = buildValidCampaignPayload()
    const codes = () => validateCampaignConfig(payload).issues.map((issue) => issue.code)
    payload.isGuaranteedPrize = false
    payload.appearance.headline = 'Подарок гарантирован каждому'
    payload.legal.rulesSummaryText = 'У всех равные шансы'
    payload.sectors[0]!.shortLabel = '90%'
    expect(codes()).toEqual(
      expect.arrayContaining(['FALSE_GUARANTEE', 'FALSE_EQUAL_ODDS', 'NOMINAL_MISMATCH'])
    )
    payload.appearance.headline = 'Подарки к визиту'
    for (const s of payload.sectors) {
      s.weight = 1
      s.stockCap = null
    }
    payload.sectors[0]!.shortLabel = 'Бонус'
    expect(codes()).toEqual([])
    payload.sectors[0]!.prizeValue = '1.001'
    expect(codes()).toContain('INVALID_FIXED_DISCOUNT')
  })

  it('flags valuation over 4000 for gifts and promo prizes only, rejects two accents', () => {
    const payload = buildValidCampaignPayload()
    const gift = payload.sectors.find((s) => s.prizeType === 'FREE_SERVICE_OR_GIFT')!
    const check = () => validateCampaignConfig(payload)
    gift.valuationRub = 4000
    expect(check().warnings.some((w) => w.code === 'TAX_REMINDER_4000')).toBe(false)
    gift.benefitKind = 'PROMO_PRIZE'
    gift.valuationRub = 4000.01
    expect(check().warnings.filter((w) => w.code === 'TAX_REMINDER_4000')).toHaveLength(1)
    gift.valuationRub = null
    payload.sectors[0]!.featured = payload.sectors[1]!.featured = true
    expect(check().issues.map((i) => i.code)).toEqual(
      expect.arrayContaining(['FEATURED_LIMIT', 'VALUATION_REQUIRED'])
    )
  })

  it('asks to announce a minimum bill before a guest leaves the phone number', () => {
    const payload = buildValidCampaignPayload()
    const asks = () =>
      validateCampaignConfig(payload).warnings.some((w) => w.code === 'MIN_CHECK_NOT_ANNOUNCED')
    payload.legal.rulesUrl = payload.legal.rulesSummaryText = ''
    payload.sectors[0]!.minCheckRub = 18000
    expect(asks()).toBe(true)
    payload.legal.rulesSummaryText = 'Скидку можно использовать при чеке от 18 000 ₽.'
    expect(asks()).toBe(false)
  })

  it('warns once about prize names a phone wheel can only show small or cut', () => {
    const starter = validateCampaignConfig(buildValidCampaignPayload())
    expect(starter.warnings.some((w) => w.code === 'WHEEL_LABEL_CRAMPED')).toBe(false)

    const payload = buildValidCampaignPayload()
    // «Биоревитализация лица» is long but still reads: it breaks into three lines.
    payload.sectors[0]!.shortLabel = 'Биоревитализация лица'
    payload.sectors[1]!.shortLabel = 'Профессиональная ультразвуковая чистка'
    const res = validateCampaignConfig(payload)
    const cramped = res.warnings.filter((w) => w.code === 'WHEEL_LABEL_CRAMPED')
    expect(cramped).toHaveLength(1)
    expect(cramped[0]!.message).toContain('«Профессиональная ультразвуковая чистка»')
    expect(res.ready).toBe(true)
  })

  it('does not warn about names the guest never sees', () => {
    // Under AUTO_HIDE, depleted sectors hidden from patients do not trigger the wheel warning.
    const autoHide = buildValidCampaignPayload()
    autoHide.exhaustedSectorMode = 'AUTO_HIDE'
    autoHide.sectors[0]!.shortLabel = 'Профессиональная ультразвуковая чистка'
    autoHide.sectors[0]!.stockCap = 1
    autoHide.sectors[0]!.issuedCount = 1
    expect(
      validateCampaignConfig(autoHide).warnings.some((w) => w.code === 'WHEEL_LABEL_CRAMPED')
    ).toBe(false)
  })

  it('ignores hidden TEST- prefix in STATIC code mode while still blocking TEST- static codes', () => {
    const payload = buildValidCampaignPayload()
    payload.sectors[0]!.codeMode = 'STATIC'
    payload.sectors[0]!.codePrefix = 'TEST-'
    payload.sectors[0]!.staticCode = 'WELCOME15'
    expect(
      validateCampaignConfig(payload).issues.some((i) => i.code === 'FORBIDDEN_TEST_PREFIX')
    ).toBe(false)

    payload.sectors[0]!.staticCode = 'TEST-15'
    expect(
      validateCampaignConfig(payload).issues.some((i) => i.code === 'FORBIDDEN_TEST_STATIC')
    ).toBe(true)
  })

  it('blocks zero-weight active sectors (AT-03) and missing unlimited fallback (AT-09)', () => {
    const payload = buildValidCampaignPayload()
    payload.sectors[0]!.weight = 0
    for (const s of payload.sectors) s.stockCap = 10

    const res = validateCampaignConfig(payload)
    expect(res.ready).toBe(false)
    expect(res.issues.some((i) => i.code === 'ZERO_WEIGHT_ACTIVE')).toBe(true)
    expect(res.issues.some((i) => i.code === 'GUARANTEED_NEEDS_UNLIMITED')).toBe(true)
  })

  it('blocks TEST-* prefixes, reserved slugs, and deleting sectors with issuedCount > 0', () => {
    const payload = buildValidCampaignPayload()
    payload.slug = 'admin'
    payload.sectors[0]!.codePrefix = 'TEST-'
    payload.sectors[1]!.id = 'sec-kept'
    payload.sectors[1]!.stockCap = 3

    const existingMap = new Map([
      ['sec-kept', { issuedCount: 5 }],
      ['sec-removed', { issuedCount: 2 }],
    ])

    const res = validateCampaignConfig(payload, { existingSectorsById: existingMap })
    expect(res.ready).toBe(false)
    expect(res.issues.some((i) => i.code === 'RESERVED_SLUG')).toBe(true)
    expect(res.issues.some((i) => i.code === 'FORBIDDEN_TEST_PREFIX')).toBe(true)
    expect(res.issues.some((i) => i.code === 'STOCK_BELOW_ISSUED')).toBe(true)
    expect(res.issues.some((i) => i.code === 'CANNOT_DELETE_ISSUED_SECTOR')).toBe(true)
  })

  it('starts with an optional name before the required phone and preserves the legacy fallback', () => {
    expect(defaultFormFields().filter((field) => field.enabled)).toMatchObject([
      { key: 'name', required: false },
      { key: 'phone', required: true, locked: true },
    ])
    expect(defaultFormFields('phone').filter((field) => field.enabled)).toMatchObject([
      { key: 'phone', required: true, locked: true },
    ])
  })

  it('reads legacy campaign copy while keeping one field name in the form', () => {
    const fields = defaultFormFields()
    expect(
      formConfigSchema.parse({
        fields: fields.map((field) => ({ ...field, placeholder: 'Пример' })),
      }).fields
    ).toEqual(fields)
    const appearance = appearanceConfigSchema.parse({ eyebrow: 'Архив', subtitle: 'Обложка' })
    expect(appearance).not.toHaveProperty('eyebrow')
    expect(appearance.subtitle).toBe('Обложка')
  })

  it('retires the previous stock copy without hiding custom certificate text', () => {
    const description = 'Покажите промокод администратору при визите в клинику.'
    expect(resultConfigSchema.parse({ resultDescription: description }).resultDescription).toBe('')
    const previous = resultOverrideSchema.parse({
      description,
      bookingLabel: 'Выбрать время в\u00a0клинике',
    })
    expect(previous.description).toBe('')
    expect(previous.bookingLabel).toBeUndefined()
    const custom = { description: 'Участвует весь декабрь', bookingLabel: 'Записаться к мастеру' }
    expect(resultOverrideSchema.parse(custom)).toEqual(custom)
  })

  it('defaults to wheel and only switches stock copy when changing the reveal', () => {
    const appearance = appearanceConfigSchema.parse({})
    expect(appearance.mechanic).toBe('wheel')
    changeMechanic(appearance, 'envelope')
    expect(appearance.ctaLabel).toBe('Открыть конверт')
    appearance.ctaLabel = 'Мой подарок'
    appearance.metaTitle = 'День клиники'
    changeMechanic(appearance, 'scratch')
    expect(appearance).toMatchObject({
      mechanic: 'scratch',
      ctaLabel: 'Мой подарок',
      metaTitle: 'День клиники',
      metaDescription: expect.stringContaining('три одинаковых'),
    })
  })

  it.each([
    ['lotto', 'Открыть окошко'],
    ['scratch', 'Получить открытку'],
  ])('opens a campaign saved with the retired %s as the scratch card', (mechanic, ctaLabel) => {
    const saved = { mechanic, metaTitle: 'День клиники', ctaLabel }
    expect(appearanceConfigSchema.parse(saved)).toMatchObject({
      mechanic: 'scratch',
      metaTitle: 'День клиники',
      ctaLabel: 'Узнать подарок',
    })
  })

  it('keeps saved layouts, defaults to an open form and ignores retired certificate flags', () => {
    expect(appearanceConfigSchema.parse({}).pageLayout).toBe('form_first')
    expect(appearanceConfigSchema.safeParse({ pageLayout: 'popup' }).success).toBe(false)
    for (const pageLayout of ['spin_first', 'form_first']) {
      const parsed = appearanceConfigSchema.safeParse({ pageLayout, headline: 'Старая акция' })
      expect(parsed.success).toBe(true)
      expect(parsed.data?.pageLayout).toBe(pageLayout)
      expect(parsed.data?.headline).toBe('Старая акция')
    }
    // Campaigns saved before the redesign still open with the settings it has dropped.
    for (const retired of [{ backgroundOverlay: false }, { textMode: 'radial' }])
      expect(appearanceConfigSchema.safeParse(retired).success).toBe(true)

    expect(resultConfigSchema.parse({ showResultQr: true, showSaveCertificate: true })).toEqual(
      resultConfigSchema.parse({})
    )
  })
})
