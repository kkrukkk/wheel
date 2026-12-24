import { allowsWebClaim, type BotChannel } from './gift-delivery'
import { RESERVED_SLUGS } from '../constants/domain'
import { evaluateContrast, pickAccessibleInk } from './wcag'
import {
  formatDaysRu,
  formatMskDateYmd,
  minimumRetentionDays,
  mskDateStartMs,
  parseRuOrIsoDateToYmd,
} from './msk'
import { lowerFirst } from './field-errors'
import { healthWord, QUIZ_LIMITS, suits } from './quiz'
import { isSafeHttpUrl, isSqnsUrl } from './sqns'
import { crampedLabels, resolveVisibleWheelSectors } from './wheel'
import { effectiveValidity, inviteEvent } from './invite'
import {
  campaignEditorPayloadSchema,
  LEGAL_DOCUMENTS,
  readDiscountValue,
  type CampaignEditorPayload,
  type InviteEvent,
} from '../schemas/campaign'

export type ValidationTab = 'campaign' | 'appearance' | 'sectors' | 'form' | 'result'

export interface ValidationIssue {
  code: string
  tab: ValidationTab
  message: string
  severity: 'blocker' | 'warning'
  /** The constructor field to open, as a payload path without list positions. */
  field?: string
  sectorIndex?: number
  formFieldIndex?: number
  /** The message without its prize name, for showing under the field itself. */
  fieldMessage?: string
}

/** Direct saves must be representable in storage and preserve live entitlements. */
export const DRAFT_SAVE_BLOCKERS: ReadonlySet<string> = new Set([
  'DUPLICATE_SECTOR_ID',
  'INVALID_SLUG',
  'RESERVED_SLUG',
  'DUPLICATE_SLUG',
  'INVALID_START_DATE',
  'INVALID_END_DATE',
  'INVALID_SCHEDULE_RANGE',
  'FORBIDDEN_TEST_PREFIX',
  'FORBIDDEN_TEST_STATIC',
  'STOCK_BELOW_ISSUED',
  'CANNOT_DELETE_ISSUED_SECTOR',
  'ZERO_WEIGHT_ACTIVE',
  'INVALID_FIXED_DISCOUNT',
  'INVALID_PERCENT_DISCOUNT',
])

/** A running campaign keeps its edits aside until publish, so only entitlement rules block. */
export const LIVE_DRAFT_SAVE_BLOCKERS: ReadonlySet<string> = new Set([
  'PUBLISHED_SLUG',
  'ZERO_WEIGHT_ACTIVE',
  'NO_ELIGIBLE_SECTORS',
  'GUARANTEED_NEEDS_UNLIMITED',
  'DUPLICATE_SECTOR_ID',
  'FORBIDDEN_TEST_PREFIX',
  'FORBIDDEN_TEST_STATIC',
  'STOCK_BELOW_ISSUED',
  'CANNOT_DELETE_ISSUED_SECTOR',
])

export interface PublishReadinessResult {
  ready: boolean
  issues: ValidationIssue[]
  warnings: ValidationIssue[]
}

/** Catch explicit claims in the short public copy, without attempting to interpret legal prose. */
function validateOfferCopy(payload: CampaignEditorPayload, issues: ValidationIssue[]) {
  const live = payload.sectors.filter((s) => s.status === 'ACTIVE')
  // One gift reaches everybody exactly when it has no limit. There is no switch for it.
  const guaranteed =
    payload.appearance.mechanic === 'invite'
      ? live.every((s) => s.stockCap === null)
      : payload.isGuaranteedPrize
  const equal =
    payload.appearance.mechanic !== 'quiz' &&
    live.every((s) => s.stockCap === null && s.weight === live[0]?.weight)
  const copy: [ValidationTab, string, string | undefined][] = [
    ['campaign', 'appearance.headline', payload.appearance.headline],
    ['campaign', 'appearance.ctaLabel', payload.appearance.ctaLabel],
    [
      'appearance',
      'appearance.subtitle',
      payload.appearance.ogImagePath ? undefined : payload.appearance.subtitle,
    ],
    ['appearance', 'appearance.metaTitle', payload.appearance.metaTitle],
    ['appearance', 'appearance.metaDescription', payload.appearance.metaDescription],
    ['form', 'legal.rulesSummaryText', payload.legal.rulesSummaryText],
  ]
  for (const [tab, field, value] of copy) {
    const text = value?.toLowerCase().replace(/\s+/g, ' ')
    if (!text) continue
    if (
      !equal &&
      /(?:^|[^а-яё])(?:(?:равные|одинаковые) шансы|шансы (?:у всех )?(?:равны|одинаковы)|равная вероятность)/.test(
        text
      )
    ) {
      issues.push({
        code: 'FALSE_EQUAL_ODDS',
        tab,
        field,
        severity: 'blocker',
        message:
          'Равные шансы можно обещать только при одинаковых весах и без лимитов у всех активных подарков.',
      })
    }
    if (
      !guaranteed &&
      /гарантированн(?:ый|ая) (?:подар|приз|сертификат|выгод|скидк)|(?:подарок|приз|сертификат) (?:гарантирован|каждому)|каждому (?:[а-яё]+ )?(?:подарок|приз|сертификат)|гарантированно/.test(
        text
      )
    ) {
      issues.push({
        code: 'FALSE_GUARANTEE',
        tab,
        field,
        severity: 'blocker',
        message:
          payload.appearance.mechanic === 'invite'
            ? 'Количество ограничено, поэтому подарок достанется не каждому. Уберите обещание или снимите лимит.'
            : 'Уберите обещание подарка каждому или включите гарантию и оставьте подарок без лимита.',
      })
    }
  }
}

/** «Подбор»: every question has something to choose from, and some answer to it leads to a gift. */
function validateQuiz(
  { appearance, sectors }: CampaignEditorPayload,
  issues: ValidationIssue[],
  warnings: ValidationIssue[]
) {
  const { quiz } = appearance
  const gifts = sectors.filter((sector) => sector.status === 'ACTIVE')
  const add = (code: string, field: string, message: string) =>
    issues.push({ code, tab: 'campaign', field, severity: 'blocker', message })
  const ids = quiz.flatMap((question) => question.answers.map((answer) => answer.id))
  if (
    appearance.pageLayout !== 'spin_first' ||
    appearance.compareLayouts ||
    appearance.allowRespin ||
    new Set(ids).size !== ids.length
  )
    issues.push({
      code: 'QUIZ_SETUP',
      tab: 'campaign',
      severity: 'blocker',
      message:
        'В подборе сначала вопросы, потом номер, без второй попытки и сравнения экранов. Выберите механику заново.',
    })
  const { min, max } = QUIZ_LIMITS.questions
  if (quiz.length < min || quiz.length > max)
    add('QUIZ_LENGTH', 'appearance.quiz', `Задайте от ${min} до ${max} вопросов.`)
  const about = (word: string) =>
    `Уберите слово «${word}»: на странице акции нельзя спрашивать о здоровье.`
  const idle: string[] = []
  quiz.forEach((question, i) => {
    const at = `appearance.quiz.${i}.`
    const word = healthWord(question.text)
    if (!question.text) add('QUIZ_TEXT', at + 'text', 'Напишите вопрос.')
    else if (word) add('QUIZ_HEALTH', at + 'text', about(word))
    question.answers.forEach((answer, j) => {
      const found = healthWord(answer.label)
      const field = `${at}answers.${j}.label`
      if (!answer.label) add('QUIZ_ANSWER', field, 'Напишите ответ или удалите его.')
      else if (found) add('QUIZ_HEALTH', field, about(found))
    })
    const lost = question.answers.filter((answer) => !gifts.some((gift) => suits(gift, answer.id)))
    if (question.answers.length < QUIZ_LIMITS.answers.min)
      add('QUIZ_ANSWERS', at + 'answers', 'Дайте хотя бы два ответа.')
    else if (lost.length === question.answers.length)
      add('QUIZ_NO_GIFTS', at + 'answers', 'Отметьте под ответами, какие подарки к ним подходят.')
    else idle.push(...lost.map((answer) => answer.label).filter(Boolean))
  })
  if (idle.length)
    warnings.push({
      code: 'QUIZ_IDLE_ANSWER',
      tab: 'campaign',
      severity: 'warning',
      message:
        idle.length === 1
          ? `Ответ «${idle[0]}» не влияет на подарок. Отметьте, что к нему подходит.`
          : `Не влияют на подарок ответы: ${idle.map((label) => `«${label}»`).join(', ')}.`,
    })
}

export function validateCampaignConfig(
  payload: CampaignEditorPayload,
  opts?: {
    nowMs?: number
    availableBots?: BotChannel[]
    dataRetentionDays?: number
    existingSlugs?: ReadonlySet<string>
    currentSlug?: string
    published?: boolean
    existingSectorsById?: ReadonlyMap<string, { issuedCount: number }>
    /** The published date and place: tickets already issued keep them. */
    liveEvent?: InviteEvent | null
  }
): PublishReadinessResult {
  const issues: ValidationIssue[] = []
  const warnings: ValidationIssue[] = []

  const delivery = payload.appearance
  const invite = delivery.mechanic === 'invite'
  const event = inviteEvent(delivery)
  const validity = effectiveValidity(payload, event)
  if (
    invite &&
    (delivery.giftMethod !== 'phone' ||
      delivery.pageLayout !== 'form_first' ||
      delivery.compareLayouts ||
      delivery.allowRespin)
  ) {
    issues.push({
      code: 'INVITE_PHONE_ONLY',
      tab: 'campaign',
      severity: 'blocker',
      message:
        'Приглашение выдаётся сразу по номеру телефона, без мессенджеров и второй попытки. Выберите механику заново.',
    })
  } else if (delivery.giftMethod !== 'phone') {
    // One connected bot is enough: the page offers the bots the server has.
    if (opts?.availableBots && !opts.availableBots.length)
      issues.push({
        code: 'GIFT_BOT_UNAVAILABLE',
        tab: 'campaign',
        field: 'appearance.giftMethod',
        severity: 'blocker',
        message:
          'Для публикации подключите на сервере бот Telegram или MAX. Черновик можно сохранить.',
      })
    if (delivery.pageLayout !== 'spin_first' || delivery.compareLayouts)
      issues.push({
        code: 'BOT_LAYOUT',
        tab: 'campaign',
        field: 'appearance.giftMethod',
        severity: 'blocker',
        message: 'Для выдачи в боте выберите розыгрыш до ввода номера без сравнения экранов.',
      })
    if (
      !delivery.botPhoneRequired &&
      payload.sectors.some((s) => s.status === 'ACTIVE' && s.codeMode === 'STATIC')
    )
      issues.push({
        code: 'BOT_STATIC',
        tab: 'campaign',
        field: 'appearance.giftMethod',
        severity: 'blocker',
        message:
          'Общий код требует номер телефона. Включите запрос номера или выберите индивидуальные коды для всех подарков.',
      })
  }
  if (delivery.mechanic === 'quiz') validateQuiz(payload, issues, warnings)
  const name = campaignEditorPayloadSchema.shape.name.safeParse(payload.name)
  if (!name.success) {
    issues.push({
      code: 'INVALID_CAMPAIGN_NAME',
      tab: 'campaign',
      field: 'name',
      severity: 'blocker',
      message: name.error.issues[0]!.message,
    })
  }

  // 1. Slug validation & reserved prefixes
  const cleanSlug = payload.slug.trim().toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(cleanSlug)) {
    issues.push({
      code: 'INVALID_SLUG',
      tab: 'campaign',
      field: 'slug',
      severity: 'blocker',
      message: 'Адрес страницы должен содержать 3–64 символа: строчная латиница, цифры и дефис.',
    })
  } else if (RESERVED_SLUGS.has(cleanSlug)) {
    issues.push({
      code: 'RESERVED_SLUG',
      tab: 'campaign',
      field: 'slug',
      severity: 'blocker',
      message: `Адрес «/c/${cleanSlug}» зарезервирован системой.`,
    })
  } else if (
    opts?.existingSlugs &&
    cleanSlug !== opts.currentSlug &&
    opts.existingSlugs.has(cleanSlug)
  ) {
    issues.push({
      code: 'DUPLICATE_SLUG',
      tab: 'campaign',
      field: 'slug',
      severity: 'blocker',
      message: `Адрес «/c/${cleanSlug}» уже используется другой акцией.`,
    })
  }

  if (opts?.published && opts.currentSlug !== cleanSlug) {
    issues.push({
      code: 'PUBLISHED_SLUG',
      tab: 'campaign',
      field: 'slug',
      severity: 'blocker',
      message: 'Адрес опубликованной акции остаётся прежним для восстановления сертификатов.',
    })
  }
  const ids = payload.sectors.map((sector) => sector.id).filter(Boolean)
  if (new Set(ids).size !== ids.length) {
    issues.push({
      code: 'DUPLICATE_SECTOR_ID',
      tab: 'sectors',
      severity: 'blocker',
      message: 'В списке дважды указан один и тот же подарок.',
    })
  }

  // 2. Schedule validation (MSK)
  const now = opts?.nowMs ?? Date.now()
  const today = formatMskDateYmd(now)
  const startYmd = parseRuOrIsoDateToYmd(payload.startsAtDate)
  const endYmd = parseRuOrIsoDateToYmd(payload.endsAtDate)
  if (payload.startsAtDate && !startYmd) {
    issues.push({
      code: 'INVALID_START_DATE',
      tab: 'campaign',
      field: 'startsAtDate',
      severity: 'blocker',
      message: 'Некорректная дата старта акции (МСК).',
    })
  }
  if (payload.endsAtDate && !endYmd) {
    issues.push({
      code: 'INVALID_END_DATE',
      tab: 'campaign',
      field: 'endsAtDate',
      severity: 'blocker',
      message: 'Некорректная дата окончания акции (МСК).',
    })
  }
  if (startYmd && endYmd && endYmd < startYmd) {
    issues.push({
      code: 'INVALID_SCHEDULE_RANGE',
      tab: 'campaign',
      field: 'endsAtDate',
      severity: 'blocker',
      message: 'Дата окончания акции не может быть раньше даты старта (МСК).',
    })
  } else if (endYmd && endYmd < today) {
    issues.push({
      code: 'CAMPAIGN_ALREADY_ENDED',
      tab: 'campaign',
      field: 'endsAtDate',
      severity: 'blocker',
      message: 'Дата окончания акции уже прошла. Укажите сегодняшнюю или более позднюю дату.',
    })
  }

  // 3. Validity mode & cooldown checks
  const fixed = validity.validityMode === 'FIXED_DATE'
  const source = fixed ? 'validityFixedDate' : 'redemptionHardCutoffDate'
  const field = event ? 'appearance.event.date' : source
  const deadline = parseRuOrIsoDateToYmd(validity[source])
  if ((fixed || validity[source]) && !deadline) {
    issues.push({
      code: fixed ? 'MISSING_FIXED_EXPIRY' : 'INVALID_REDEMPTION_CUTOFF',
      tab: 'campaign',
      field,
      severity: 'blocker',
      message: event
        ? 'Укажите дату мероприятия.'
        : 'Укажите корректную дату окончания действия сертификата (МСК).',
    })
  }
  if (
    deadline &&
    (deadline < today || (startYmd && deadline < startYmd) || (endYmd && deadline < endYmd))
  ) {
    issues.push({
      code: 'CERTIFICATE_EXPIRES_TOO_EARLY',
      tab: 'campaign',
      field,
      severity: 'blocker',
      message:
        deadline < today
          ? event
            ? 'Мероприятие уже прошло. Выберите новую дату.'
            : 'Срок действия сертификата уже истёк. Выберите новую дату.'
          : event
            ? 'Акция должна начаться и закончиться не позже дня мероприятия.'
            : 'Сертификат должен действовать до последнего дня акции включительно.',
    })
  }
  if (!fixed && (!validity.validityRelativeDays || validity.validityRelativeDays < 1)) {
    issues.push({
      code: 'INVALID_RELATIVE_DAYS',
      tab: 'campaign',
      field: 'validityRelativeDays',
      severity: 'blocker',
      message: 'Срок действия сертификата должен быть не менее 1 дня.',
    })
  }

  if (
    opts?.dataRetentionDays &&
    (deadline || (!fixed && !validity[source])) &&
    (fixed ||
      (Number.isInteger(validity.validityRelativeDays) &&
        Number(validity.validityRelativeDays) > 0))
  ) {
    const firstIssue = startYmd ? Math.max(now, mskDateStartMs(startYmd)) : now
    const required = minimumRetentionDays(validity, firstIssue)
    if (required > opts.dataRetentionDays) {
      issues.push({
        code: 'CERTIFICATE_OUTLIVES_RETENTION',
        tab: 'campaign',
        field: fixed ? field : 'validityRelativeDays',
        severity: 'blocker',
        message:
          `Данные хранятся ${formatDaysRu(opts.dataRetentionDays)}, а для этого срока нужно ${formatDaysRu(required)}. ` +
          (event
            ? 'Начните акцию ближе к дате мероприятия.'
            : 'Сократите срок сертификата или укажите более раннюю предельную дату.'),
      })
    }
  }

  if (
    payload.cooldownMode === 'CLINIC_COOLDOWN_DAYS' &&
    (!payload.cooldownDays || payload.cooldownDays < 1)
  ) {
    issues.push({
      code: 'INVALID_COOLDOWN_DAYS',
      tab: 'campaign',
      field: 'cooldownDays',
      severity: 'blocker',
      message: 'Укажите паузу между участиями в разных акциях (в днях).',
    })
  }

  if (
    payload.cooldownMode === 'CLINIC_COOLDOWN_DAYS' &&
    opts?.dataRetentionDays &&
    (payload.cooldownDays ?? 0) > opts.dataRetentionDays
  ) {
    issues.push({
      code: 'COOLDOWN_OUTLIVES_RETENTION',
      tab: 'campaign',
      field: 'cooldownDays',
      severity: 'blocker',
      message: `Пауза между акциями не может превышать срок хранения данных — ${formatDaysRu(opts.dataRetentionDays)}.`,
    })
  }

  // 4. Sector count, weights, stock & INV-2.1 / INV-6.2 / INV-8.2 / INV-10.3
  validateOfferCopy(payload, issues)
  const activeSectors = payload.sectors.filter((s) => s.status !== 'ARCHIVED')
  if (invite && activeSectors.length !== 1) {
    issues.push({
      code: 'INVITE_ONE_GIFT',
      tab: 'sectors',
      severity: 'blocker',
      message: activeSectors.length
        ? 'В приглашении один подарок. Выберите, какой оставить.'
        : 'Добавьте подарок, который получит гость.',
    })
  } else if (!invite && (activeSectors.length < 2 || activeSectors.length > 12)) {
    issues.push({
      code: 'INVALID_SECTOR_COUNT',
      tab: 'sectors',
      severity: 'blocker',
      message: 'В акции должно быть от 2 до 12 активных подарков.',
    })
  } else if (activeSectors.length > 8) {
    warnings.push({
      code: 'MANY_SECTORS',
      tab: 'sectors',
      severity: 'warning',
      message: 'На телефоне лучше читаются 6–8 подарков. Проверьте подписи на экране 360×640.',
    })
  }

  let eligibleTotalWeight = 0
  let unlimitedEligibleCount = 0

  for (const [sectorIndex, sec] of payload.sectors.entries()) {
    const sectorIssue = (code: string, field: string, text: string): ValidationIssue => ({
      code,
      tab: 'sectors',
      severity: 'blocker',
      field,
      sectorIndex,
      message: `Подарок «${sec.shortLabel}»: ${lowerFirst(text)}`,
      fieldMessage: text,
    })
    const existingIssued =
      (sec.id ? opts?.existingSectorsById?.get(sec.id)?.issuedCount : undefined) ??
      sec.issuedCount ??
      0

    // INV-10.3: Ban TEST-* prefixes (in auto-generated mode) & static codes everywhere
    if (
      sec.codeMode === 'AUTO_GENERATED' &&
      sec.codePrefix.replace(/\s/g, '').toUpperCase().startsWith('TEST')
    ) {
      issues.push(
        sectorIssue(
          'FORBIDDEN_TEST_PREFIX',
          'sectors.codePrefix',
          'Префикс TEST- зарезервирован для тестового режима.'
        )
      )
    }
    if (sec.codeMode === 'STATIC') {
      const staticCode = (sec.staticCode || '').trim()
      if (staticCode.length < 3) {
        issues.push(
          sectorIssue(
            'MISSING_STATIC_CODE',
            'sectors.staticCode',
            'Укажите общий промокод: не меньше 3 символов.'
          )
        )
      } else if (staticCode.replace(/\s/g, '').toUpperCase().startsWith('TEST')) {
        issues.push(
          sectorIssue(
            'FORBIDDEN_TEST_STATIC',
            'sectors.staticCode',
            'Общий промокод не может начинаться с TEST-.'
          )
        )
      }
    }

    // INV-8.2: Never lower stock_cap below already issued_count
    if (sec.stockCap !== null && sec.stockCap < existingIssued) {
      issues.push(
        sectorIssue(
          'STOCK_BELOW_ISSUED',
          'sectors.stockCap',
          `Лимит ${sec.stockCap} меньше уже выданных сертификатов: ${existingIssued}.`
        )
      )
    }

    if (sec.status === 'ARCHIVED') continue

    // INV-2.1: Active sectors cannot have weight = 0
    if (!Number.isInteger(sec.weight) || sec.weight < 1 || sec.weight > 9999) {
      issues.push(sectorIssue('ZERO_WEIGHT_ACTIVE', 'sectors.weight', 'Укажите вес от 1 до 9999.'))
    } else {
      const isDepleted = sec.stockCap !== null && existingIssued >= sec.stockCap
      if (!isDepleted) {
        eligibleTotalWeight += sec.weight
        if (sec.stockCap === null) {
          unlimitedEligibleCount += 1
        }
      }
    }

    const discount = readDiscountValue(sec)
    const nominal = /^[−-]?(\d+(?:[,.]\d+)?)(₽|%)$/.exec(sec.shortLabel.replace(/\s/g, ''))
    if (
      discount !== null &&
      nominal &&
      (Number(nominal[1]!.replace(',', '.')) !== discount ||
        (nominal[2] === '%') !== (sec.prizeType === 'PERCENT_DISCOUNT'))
    ) {
      issues.push(
        sectorIssue(
          'NOMINAL_MISMATCH',
          'sectors.shortLabel',
          `Сумма или процент в коротком названии не совпадает с полем «${
            sec.prizeType === 'PERCENT_DISCOUNT' ? 'Размер скидки' : 'Сумма скидки'
          }».`
        )
      )
    }
    if (sec.prizeType !== 'FREE_SERVICE_OR_GIFT' && discount === null) {
      const fixed = sec.prizeType === 'FIXED_DISCOUNT'
      issues.push(
        sectorIssue(
          sec.prizeValue.trim() ? 'INVALID_' + sec.prizeType : 'DISCOUNT_REQUIRED',
          'sectors.prizeValue',
          fixed
            ? 'Укажите сумму от 0,01 до 1 000 000 ₽ с точностью до копеек.'
            : 'Укажите целое число от 1 до 100%.'
        )
      )
    }

    if (sec.prizeType === 'FREE_SERVICE_OR_GIFT') {
      if (!sec.prizeValue.trim())
        issues.push(
          sectorIssue(
            'GIFT_NAME_REQUIRED',
            'sectors.prizeValue',
            'Укажите название услуги или подарка.'
          )
        )
      if (!sec.valuationRub || sec.benefitKind === 'DISCOUNT')
        issues.push(
          sectorIssue(
            'VALUATION_REQUIRED',
            'sectors.valuationRub',
            'Укажите категорию и оценочную стоимость подарка.'
          )
        )
      else if (sec.valuationRub > 4000)
        warnings.push({
          code: 'TAX_REMINDER_4000',
          tab: 'sectors',
          severity: 'warning',
          message: `«${sec.shortLabel}» дороже 4 000 ₽. Передайте сведения бухгалтерии.`,
        })
    } else if (sec.benefitKind && sec.benefitKind !== 'DISCOUNT') {
      issues.push(sectorIssue('BENEFIT_TYPE', 'sectors.benefitKind', 'Проверьте категорию скидки.'))
    }
    if (sec.featured && activeSectors.filter((s) => s.featured).length > 1)
      issues.push(
        sectorIssue('FEATURED_LIMIT', 'sectors.featured', 'Выделить можно только один подарок.')
      )
    if (!event && sec.sqnsUrlOverride && !isSqnsUrl(sec.sqnsUrlOverride)) {
      issues.push(
        sectorIssue(
          'INVALID_SECTOR_SQNS_URL',
          'sectors.sqnsUrlOverride',
          'Укажите полную ссылку, начиная с https://.'
        )
      )
    }

    // Contrast check
    const ink = pickAccessibleInk(sec.colorHex, '#1F1D1A', '#FAF8F4')
    const contrast = evaluateContrast(ink, sec.colorHex)
    if (payload.appearance.mechanic === 'wheel' && !contrast.passesAA) {
      warnings.push({
        code: 'LOW_SECTOR_CONTRAST',
        tab: 'sectors',
        severity: 'warning',
        message: `Подарок «${sec.shortLabel}»: контрастность текста ${contrast.ratio}:1 ниже WCAG AA (4.5:1).`,
      })
    }
  }

  // INV-8.2: Check that no existing sector with issuedCount > 0 was hard-deleted
  if (opts?.existingSectorsById) {
    const incomingIds = new Set(payload.sectors.map((s) => s.id).filter(Boolean))
    for (const [sectorId, meta] of opts.existingSectorsById.entries()) {
      if (meta.issuedCount > 0 && !incomingIds.has(sectorId)) {
        issues.push({
          code: 'CANNOT_DELETE_ISSUED_SECTOR',
          tab: 'sectors',
          severity: 'blocker',
          message:
            'Нельзя удалить подарок, по которому уже выданы сертификаты: уберите его в архив.',
        })
      }
    }
  }

  // Prize names a 360px phone wheel can only show small. One warning names them all.
  // Measure the visible wheel patients actually see (e.g. AUTO_HIDE hides depleted sectors).
  const visibleWheelSectors = resolveVisibleWheelSectors(
    activeSectors.map((sec, idx) => ({
      id: sec.id || `sector-${idx}`,
      shortLabel: sec.shortLabel,
      colorHex: sec.colorHex,
      weight: sec.weight,
      stockCap: sec.stockCap,
      issuedCount:
        (sec.id ? opts?.existingSectorsById?.get(sec.id)?.issuedCount : undefined) ??
        sec.issuedCount ??
        0,
      status: sec.status,
    })),
    payload.exhaustedSectorMode
  )
  if (
    payload.appearance.mechanic === 'wheel' &&
    visibleWheelSectors.length >= 2 &&
    visibleWheelSectors.length <= 12
  ) {
    const cramped = crampedLabels(visibleWheelSectors, payload.appearance.textMode)
    if (cramped.length) {
      const names = cramped.map((sec) => `«${sec.shortLabel}»`).join(', ')
      warnings.push({
        code: 'WHEEL_LABEL_CRAMPED',
        tab: 'sectors',
        severity: 'warning',
        message:
          (cramped.length === 1 ? `Надпись ${names} на телефоне` : `Надписи ${names} на телефоне`) +
          ' выйдет мелкой. Сократите её, а полное название оставьте в описании подарка.',
      })
    }
  }

  // INV-2.1: Total eligible weight must be > 0
  if (invite && activeSectors.length && eligibleTotalWeight <= 0) {
    // Running out is the normal end of a limited invitation: its page can still be edited.
    warnings.push({
      code: 'INVITE_SOLD_OUT',
      tab: 'sectors',
      field: 'sectors.stockCap',
      sectorIndex: payload.sectors.indexOf(activeSectors[0]!),
      severity: 'warning',
      message: 'Всё разобрали. Чтобы выдавать дальше, увеличьте количество.',
    })
  } else if (eligibleTotalWeight <= 0) {
    issues.push({
      code: 'NO_ELIGIBLE_SECTORS',
      tab: 'sectors',
      severity: 'blocker',
      message: 'В акции нет ни одного доступного подарка с весом больше нуля и остатком.',
    })
  }

  // INV-6.2 & INV-6.3: Guaranteed prize requires >= 1 active unlimited sector
  if (!invite && payload.isGuaranteedPrize && unlimitedEligibleCount < 1) {
    issues.push({
      code: 'GUARANTEED_NEEDS_UNLIMITED',
      tab: 'sectors',
      severity: 'blocker',
      message:
        'Чтобы подарок получал каждый гость, оставьте хотя бы один из них без лимита и с весом от 1.',
    })
  }

  if (event) {
    const missing = (field: string, message: string) =>
      issues.push({
        code: 'EVENT_INCOMPLETE',
        tab: 'campaign',
        field,
        severity: 'blocker',
        message,
      })
    if (!event.time) missing('appearance.event.time', 'Укажите время начала.')
    if (event.place.trim().length < 3) missing('appearance.event.place', 'Укажите, куда прийти.')
  }

  const { liveEvent } = opts ?? {}
  if (
    liveEvent &&
    (liveEvent.date !== event?.date ||
      liveEvent.time !== event.time ||
      liveEvent.place !== event.place) &&
    [...(opts?.existingSectorsById?.values() ?? [])].some((s) => s.issuedCount > 0)
  ) {
    warnings.push({
      code: 'EVENT_CHANGED_AFTER_ISSUE',
      tab: 'campaign',
      field: 'appearance.event.date',
      severity: 'warning',
      message:
        'На выданных приглашениях останутся прежние дата, время и место. Сообщите гостям о переносе: их номера есть в разделе «Заявки».',
    })
  }

  // Bot-only campaigns hide the web form and never collect its fields.
  if (allowsWebClaim(payload.appearance.giftMethod)) {
    const phoneField = payload.form.fields.find((f) => f.key === 'phone')
    if (!phoneField || !phoneField.enabled || !phoneField.required) {
      issues.push({
        code: 'PHONE_FIELD_REQUIRED',
        tab: 'form',
        severity: 'blocker',
        message: 'Поле с телефоном обязательно и не может быть отключено.',
      })
    }
    const visitIndex = payload.form.fields.findIndex((field) => field.key === 'visit_type')
    const visitField = payload.form.fields[visitIndex]
    if (visitField?.enabled) {
      const options = visitField.options ?? []
      if (
        options.length === 0 ||
        options.some((option) => !option.trim()) ||
        new Set(options).size !== options.length
      ) {
        issues.push({
          code: 'INVALID_VISIT_OPTIONS',
          tab: 'form',
          field: 'form.fields.options',
          formFieldIndex: visitIndex,
          severity: 'blocker',
          message: `Добавьте уникальные варианты для поля «${visitField.label}».`,
        })
      }
    }
  }

  // 6. Legal & Result URLs check
  for (const { url, text, label } of LEGAL_DOCUMENTS) {
    if (payload.legal[url] && !payload.legal[text]?.trim()) {
      issues.push({
        code: 'MISSING_DOCUMENT_COPY',
        tab: 'form',
        field: `legal.${text}`,
        severity: 'blocker',
        message: `Добавьте текст документа «${label}» для этой редакции.`,
        fieldMessage: 'Вставьте полный текст по указанной ссылке.',
      })
    }
  }
  const legalUrlLabels = {
    pdnConsentUrl: 'согласие об обработке персональных данных',
    privacyPolicyUrl: 'политику конфиденциальности',
  } as const
  const badLegalUrl = (Object.keys(legalUrlLabels) as Array<keyof typeof legalUrlLabels>).find(
    (key) => !isSafeHttpUrl(payload.legal[key])
  )
  if (badLegalUrl) {
    issues.push({
      code: 'MISSING_LEGAL_URLS',
      tab: 'form',
      field: `legal.${badLegalUrl}`,
      severity: 'blocker',
      message: `Укажите полную ссылку на ${legalUrlLabels[badLegalUrl]}, начиная с https://.`,
      fieldMessage: 'Укажите полную ссылку, начиная с https://.',
    })
  }
  // With the form first a guest leaves the phone number before the ticket shows a minimum bill.
  // The ticket of an invitation names its conditions before the phone is asked for.
  if (
    !invite &&
    !payload.legal.rulesUrl &&
    !payload.legal.rulesSummaryText?.trim() &&
    activeSectors.some((sec) => sec.minCheckRub)
  ) {
    warnings.push({
      code: 'MIN_CHECK_NOT_ANNOUNCED',
      tab: 'result',
      field: 'legal.rulesSummaryText',
      severity: 'warning',
      message:
        'У подарков есть минимальный чек, а гость узнает о нём только вместе с подарком. Напишите об этом в условиях акции.',
    })
  }
  if (payload.legal.rulesUrl && !isSafeHttpUrl(payload.legal.rulesUrl)) {
    issues.push({
      code: 'INVALID_RULES_URL',
      tab: 'form',
      field: 'legal.rulesUrl',
      severity: 'blocker',
      message: 'Укажите корректную ссылку на полные правила акции.',
    })
  }
  // Guests of an event come on its day: they are not offered a booking.
  if (
    !inviteEvent(payload.appearance) &&
    payload.result.sqnsBookingUrl &&
    !isSqnsUrl(payload.result.sqnsBookingUrl)
  ) {
    issues.push({
      code: 'INVALID_SQNS_URL',
      tab: 'result',
      field: 'result.sqnsBookingUrl',
      severity: 'blocker',
      message: 'Ссылка онлайн-записи SQNS должна начинаться с https://.',
    })
  }

  return {
    ready: issues.length === 0,
    issues,
    warnings,
  }
}
