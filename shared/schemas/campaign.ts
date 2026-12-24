import {
  mechanics,
  mechanicCopy,
  readMechanic,
  readStockCopy,
  type Mechanic,
} from '../domain/mechanic'
import { QUIZ_LIMITS, starterQuiz } from '../domain/quiz'
import { giftMethods, readGiftMethod } from '../domain/gift-delivery'
import { z } from 'zod'
import {
  CODE_MODES,
  type CampaignStatus,
  COOLDOWN_MODES,
  DEFAULT_PDN_CONSENT_URL,
  EXHAUSTED_SECTOR_MODES,
  PRIZE_TYPES,
  RESERVED_SLUGS,
  VALIDITY_MODES,
} from '../constants/domain'
import {
  getPresetById,
  HEADER_STYLES,
  PRESET_IDS,
  WHEEL_RIM_STYLES,
  type PresetId,
} from '../constants/presets'
import { WHEEL_TEXT_MODES, wheelColors } from '../domain/wheel'

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/

const TRANSFERABILITY_VALUES = ['PHONE_BOUND', 'TRANSFERABLE'] as const
const PATIENT_ELIGIBILITY_VALUES = ['ALL', 'NEW_ONLY', 'EXISTING_ONLY'] as const

const formFieldKeySchema = z.enum(['phone', 'name', 'messenger', 'email', 'visit_type'])

const optionalYmdDateSchema = z.preprocess(
  (v) => (typeof v === 'string' && !v.trim() ? null : v),
  z.iso.date('Укажите существующую дату в формате ГГГГ-ММ-ДД').nullable().optional()
)

const campaignFormFieldSchema = z.object({
  id: z.string().min(1).max(64),
  key: formFieldKeySchema,
  label: z
    .string()
    .trim()
    .min(1, 'Укажите название поля.')
    .max(80, 'Название поля — до 80 символов.'),
  type: z.enum(['tel', 'text', 'email', 'select']),
  options: z
    .preprocess(
      (v) =>
        Array.isArray(v)
          ? v.map((item) => (typeof item === 'string' ? item.trim() : item)).filter(Boolean)
          : v,
      z.array(z.string().trim().min(1).max(80)).max(10)
    )
    .optional(),
  enabled: z.boolean(),
  required: z.boolean(),
  locked: z.boolean().optional(),
})
export type CampaignFormField = z.infer<typeof campaignFormFieldSchema>

/** A draft keeps an event that is not filled in yet: what is missing stops only the publishing. */
const inviteEventSchema = z.object({
  date: z.iso.date('Укажите дату мероприятия.').or(z.literal('')),
  time: z.string().regex(/^(([01]\d|2[0-3]):[0-5]\d)?$/, 'Укажите время начала.'),
  place: z.string().trim().max(160, 'Место — до 160 символов.'),
})
export type InviteEvent = z.infer<typeof inviteEventSchema>

/** Blank texts survive a save of the draft, like a half-filled event. */
const quizQuestionSchema = z.object({
  text: z.string().trim().max(QUIZ_LIMITS.text, `Вопрос — до ${QUIZ_LIMITS.text} символов.`),
  answers: z
    .array(
      z.object({
        id: z.string().min(1).max(36),
        label: z
          .string()
          .trim()
          .max(QUIZ_LIMITS.label, `Ответ — до ${QUIZ_LIMITS.label} символов.`),
      })
    )
    .max(QUIZ_LIMITS.answers.max),
})
export type QuizQuestion = z.infer<typeof quizQuestionSchema>

export const appearanceConfigSchema = z.object({
  mechanic: z.preprocess(readMechanic, z.enum(mechanics)).default('wheel'),
  giftMethod: z.preprocess(readGiftMethod, z.enum(giftMethods)).default('phone'),
  botPhoneRequired: z.boolean().default(true),
  /** An invitation to something with a date and a place. */
  event: inviteEventSchema.nullable().default(null),
  /** The questions of «Подбор». Which gifts an answer suits is kept with the gifts. */
  quiz: z.array(quizQuestionSchema).max(QUIZ_LIMITS.questions.max).default([]),
  headerStyle: z.enum(HEADER_STYLES).default('plain'),
  rimStyle: z.enum(WHEEL_RIM_STYLES).default('architectural'),
  textMode: z.enum(WHEEL_TEXT_MODES).default('auto'),
  allowRespin: z.boolean().default(false),
  compareLayouts: z.boolean().default(false),
  pageLayout: z.enum(['form_first', 'spin_first']).default('form_first'),
  headline: z
    .string()
    .trim()
    .min(1, 'Укажите заголовок страницы.')
    .max(160, 'Заголовок страницы — до 160 символов.')
    .default(mechanicCopy.wheel.headline),
  subtitle: z.string().trim().max(320).default(''),
  ctaLabel: z
    .preprocess(
      readStockCopy,
      z.string().trim().min(1, 'Укажите текст кнопки.').max(60, 'Текст кнопки — до 60 символов.')
    )
    .default(mechanicCopy.wheel.ctaLabel),
  showLogo: z.boolean().default(true),
  // Kept so that saved campaigns and versions still parse. The theme sets every colour now.
  accentColor: z.string().regex(HEX_COLOR_RE).default('#5A5037'),
  backgroundImagePath: z.string().trim().max(260).nullable().optional(),
  // Kept for saved campaigns: words no longer lie on the photograph, so nothing dims it.
  backgroundOverlay: z.boolean().default(true),
  logoImagePath: z.string().trim().max(260).nullable().optional(),
  ogImagePath: z.string().trim().max(260).nullable().optional(),
  metaTitle: z
    .preprocess(readStockCopy, z.string().trim().max(120))
    .default(mechanicCopy.wheel.metaTitle),
  metaDescription: z
    .preprocess(readStockCopy, z.string().trim().max(260))
    .default(mechanicCopy.wheel.metaDescription),
})
export type AppearanceConfig = z.infer<typeof appearanceConfigSchema>

export const formConfigSchema = z.object({
  fields: z
    .array(campaignFormFieldSchema)
    .min(1)
    .max(8)
    .refine(
      (fields) => new Set(fields.map((f) => f.key)).size === fields.length,
      'Каждое поле можно добавить в форму только один раз.'
    ),
})
export type FormConfig = z.infer<typeof formConfigSchema>

export const LEGAL_DOCUMENTS = [
  { url: 'pdnConsentUrl', text: 'pdnDocument', label: 'Согласие на обработку данных' },
  { url: 'privacyPolicyUrl', text: 'privacyDocument', label: 'Политика конфиденциальности' },
  { url: 'rulesUrl', text: 'rulesDocument', label: 'Правила акции' },
] as const

const documentCopy = z.string().trim().max(80_000).default('')
export const legalConfigSchema = z.object({
  pdnDocument: documentCopy,
  privacyDocument: documentCopy,
  rulesDocument: documentCopy,
  pdnConsentUrl: z.string().url().default(DEFAULT_PDN_CONSENT_URL),
  privacyPolicyUrl: z.string().url().default('https://reme-clinic.ru/privacy-policy'),
  rulesUrl: z.string().url().optional().or(z.literal('')),
  organizerLegalLine: z
    .string()
    .trim()
    .min(10)
    .max(400)
    .default(
      'ООО «РАЗВИТИЕ» · ИНН 7728309333 · Лицензия на осуществление медицинской деятельности № Л041-01137-77/00654513 · Москва, пр-д Берёзовой Рощи, д. 10 (м. ЦСКА), ежедневно 10:00–21:00.'
    ),
  minAge: z.number().int().min(14).max(21).default(18),
  singleUse: z.literal(true).default(true),
  nonStackable: z.boolean().default(true),
  stackableWithLoyalty: z.boolean().default(false),
  transferability: z.enum(TRANSFERABILITY_VALUES).default('PHONE_BOUND'),
  patientEligibility: z.enum(PATIENT_ELIGIBILITY_VALUES).default('ALL'),
  rulesSummaryText: z.string().trim().max(1500).optional(),
})
export type LegalConfig = z.infer<typeof legalConfigSchema>

/** Drop only previous stock text, including from frozen results. Never rewrite historical records. */
export function certificateNote(text?: string) {
  if (!text) return ''
  const normalized = text.trim().replace(/\s+/gu, ' ')
  return normalized === 'Покажите промокод администратору при визите в клинику.' ||
    normalized ===
      'Покажите промокод или назовите ваш номер телефона администратору клиники при визите.' ||
    normalized === 'Покажите код администратору при визите.'
    ? ''
    : text
}

export function certificateBookingLabel(text?: string) {
  return text?.trim().replace(/\s+/gu, ' ') === 'Выбрать время в клинике' ? undefined : text
}

const bookingLabelSchema = z.string().trim().max(60).transform(certificateBookingLabel).optional()

export const resultConfigSchema = z.object({
  resultHeadline: z
    .string()
    .trim()
    .min(1, 'Укажите надзаголовок сертификата.')
    .max(120, 'Надзаголовок сертификата — до 120 символов.')
    .default('Подарочный сертификат'),
  resultDescription: z
    .string()
    .trim()
    .max(500, 'Текст под промокодом — до 500 символов.')
    .default('')
    .transform(certificateNote),
  sqnsBookingUrl: z.string().trim().max(500).default(''),
  customEndedHeadline: z.string().trim().max(160).optional(),
  customEndedDescription: z.string().trim().max(400).optional(),
})
export type ResultConfig = z.infer<typeof resultConfigSchema>

const benefitFields = {
  benefitKind: z.enum(['DISCOUNT', 'GIFT', 'PROMO_PRIZE']).optional(),
  valuationRub: z.number().positive().max(5000000).multipleOf(0.01).nullable().optional(),
  featured: z.boolean().optional(),
}

const discountAmount = z.number().positive().max(1_000_000).multipleOf(0.01)
const discountPercent = z.number().int().min(1).max(100)
const discountLimit = z.number().int().min(0).max(5_000_000).nullable().optional()

export const prizePayloadSchema = z.object({
  ...benefitFields,
  amountRub: discountAmount.nullish(),
  percent: discountPercent.nullish(),
  maxDiscountRub: discountLimit,
  giftName: z.string().trim().max(160).nullable().optional(),
  conditionText: z.string().trim().max(240).nullable().optional(),
  shortSublabel: z.string().trim().max(24).optional(),
  serviceLine: z.string().trim().max(180).optional(),
})
export type PrizePayload = z.infer<typeof prizePayloadSchema>

/** Answers of «Подбор» that lead to this gift. */
const quizAnswersSchema = z.array(z.string().max(36)).max(20).optional()

export const offerRulesSchema = z.object({
  eligibleServicesText: z.string().trim().max(240).default('Процедуры клиники Re’Me'),
  minCheckRub: z.number().int().min(0).max(5_000_000).nullable().default(null),
  stackableWithOtherPromos: z.boolean().default(false),
  stackableWithLoyaltyBonuses: z.boolean().default(false),
  transferability: z.enum(TRANSFERABILITY_VALUES).optional(),
  patientEligibility: z.enum(PATIENT_ELIGIBILITY_VALUES).optional(),
  minAge: z.number().int().min(14).max(21).optional(),
  quizAnswers: quizAnswersSchema,
})
export type OfferRules = z.infer<typeof offerRulesSchema>

export const resultOverrideSchema = z.object({
  headline: z.string().trim().max(120).optional(),
  description: z.string().trim().max(500).transform(certificateNote).optional(),
  bookingLabel: bookingLabelSchema,
  sqnsUrl: z.string().trim().max(500).optional(),
  imagePath: z.string().trim().max(260).nullable().optional(),
})
export type ResultOverride = z.infer<typeof resultOverrideSchema>

const sectorInputSchema = z.object({
  ...benefitFields,
  id: z.string().min(1).max(64).optional(),
  displayOrder: z.number().int().min(0).max(255).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).default('ACTIVE'),
  shortLabel: z
    .string()
    .trim()
    .min(1, 'Укажите надпись на колесе.')
    .max(24, 'Надпись на колесе — до 24 символов.'),
  shortSublabel: z.string().trim().max(24).optional().default(''),
  fullTitle: z
    .string()
    .trim()
    .min(1, 'Укажите полное описание подарка.')
    .max(200, 'Полное описание подарка — до 200 символов.'),
  serviceLine: z.string().trim().max(180).optional().default(''),
  colorHex: z.string().regex(HEX_COLOR_RE, 'Некорректный HEX-цвет'),
  iconPath: z.string().trim().max(260).nullable().optional(),
  prizeType: z.enum(PRIZE_TYPES),
  prizeValue: z.string().trim().max(160, 'Значение подарка — до 160 символов.').default(''),
  minCheckRub: z.number().int().min(0).max(5_000_000).nullable().optional().default(null),
  maxDiscountRub: discountLimit.default(null),
  eligibleServices: z.string().trim().max(240).optional().default('Процедуры клиники Re’Me'),
  weight: z.number().int().min(0).max(9999),
  stockCap: z.number().int().min(1).max(1_000_000).nullable(),
  issuedCount: z.number().int().min(0).optional().default(0),
  codeMode: z.enum(CODE_MODES).default('AUTO_GENERATED'),
  codePrefix: z.preprocess(
    (v) => (typeof v === 'string' && !v.trim() ? 'REME-' : v),
    z
      .string()
      .trim()
      .min(1, 'Укажите префикс промокода.')
      .max(16, 'Префикс промокода — до 16 символов.')
      .default('REME-')
  ),
  staticCode: z.string().trim().max(32).nullable().optional(),
  lowStockThreshold: z.number().int().min(1).max(1000).default(5),
  resultHeadlineOverride: z.string().trim().max(120).optional().default(''),
  resultDescriptionOverride: z
    .string()
    .trim()
    .max(500)
    .transform(certificateNote)
    .optional()
    .default(''),
  bookingLabel: bookingLabelSchema,
  sqnsUrlOverride: z.string().trim().max(500).optional().default(''),
  resultImagePath: z.string().trim().max(260).nullable().optional(),
  quizAnswers: quizAnswersSchema,
})
export type SectorEditorInput = z.infer<typeof sectorInputSchema>

/** The editor accepts a blank draft. Published discounts must fit the stored prize format. */
export function readDiscountValue(sector: Pick<SectorEditorInput, 'prizeType' | 'prizeValue'>) {
  if (sector.prizeType === 'FREE_SERVICE_OR_GIFT') return null
  const raw = sector.prizeValue.trim().replace(',', '.')
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return null
  const schema = sector.prizeType === 'FIXED_DISCOUNT' ? discountAmount : discountPercent
  const result = schema.safeParse(Number(raw))
  return result.success ? result.data : null
}

export function sectorBenefit(sector: Pick<SectorEditorInput, 'prizeType' | 'prizeValue'>) {
  const discount = readDiscountValue(sector)
  return {
    amountRub: sector.prizeType === 'FIXED_DISCOUNT' ? discount : null,
    percent: sector.prizeType === 'PERCENT_DISCOUNT' ? discount : null,
    giftName: sector.prizeType === 'FREE_SERVICE_OR_GIFT' ? sector.prizeValue : null,
  }
}

export const campaignEditorPayloadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Введите название акции (от 2 символов).')
    .max(120, 'Сократите название акции до 120 символов.'),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(SLUG_RE, 'Только строчная латиница, цифры и дефис (3–64 символа)')
    .refine((s) => !RESERVED_SLUGS.has(s), 'Этот адрес зарезервирован системой'),
  isGuaranteedPrize: z.boolean().default(true),
  startsAtDate: optionalYmdDateSchema,
  endsAtDate: optionalYmdDateSchema,
  showCountdown: z.boolean().default(true),
  exhaustedSectorMode: z.enum(EXHAUSTED_SECTOR_MODES).default('MARK_DEPLETED'),
  cooldownMode: z.enum(COOLDOWN_MODES).default('INDEPENDENT'),
  cooldownDays: z.number().int().min(1).max(365).nullable().optional(),
  validityMode: z.enum(VALIDITY_MODES).default('RELATIVE_DAYS'),
  validityFixedDate: optionalYmdDateSchema,
  validityRelativeDays: z.number().int().min(1).max(365).nullable().optional(),
  redemptionHardCutoffDate: optionalYmdDateSchema,
  themePreset: z.enum(PRESET_IDS).default(PRESET_IDS[0]),
  appearance: appearanceConfigSchema,
  form: formConfigSchema,
  legal: legalConfigSchema,
  result: resultConfigSchema,
  // Retired gifts with issued certificates stay in the ledger. How many may be active depends on
  // the mechanic: one for an invitation, 2–12 for a draw.
  sectors: z.array(sectorInputSchema).min(1).max(256),
  editRevision: z.number().int().positive().optional(),
})
export type CampaignEditorPayload = z.infer<typeof campaignEditorPayloadSchema>

/** Only the artwork goes to the preview. No weights, inventory, codes or contact settings. */
export const linkCoverSchema = z.object({
  presetId: z.enum(PRESET_IDS),
  isGuaranteedPrize: z.boolean(),
  appearance: appearanceConfigSchema.pick({
    mechanic: true,
    rimStyle: true,
    textMode: true,
    headline: true,
    subtitle: true,
    ctaLabel: true,
    showLogo: true,
    logoImagePath: true,
    ogImagePath: true,
    backgroundImagePath: true,
    event: true,
    quiz: true,
  }),
  sectors: z
    .array(
      sectorInputSchema
        .pick({ shortLabel: true, fullTitle: true, colorHex: true, featured: true })
        .extend({ isDepleted: z.boolean() })
    )
    .min(1)
    .max(24),
})
export type LinkCover = z.infer<typeof linkCoverSchema>

export const createCampaignSchema = z.object({
  mechanic: appearanceConfigSchema.shape.mechanic,
  presetId: z
    .enum(PRESET_IDS)
    .refine((id) => !getPresetById(id).retired, 'Выберите тему из текущей коллекции.')
    .default(PRESET_IDS[0]),
  name: z.string().trim().min(2).max(120).optional(),
  slug: z.string().trim().toLowerCase().regex(SLUG_RE).optional(),
})

export function defaultFormFields(
  preset: 'name-phone' | 'phone' = 'name-phone'
): CampaignFormField[] {
  const phone: CampaignFormField = {
    id: 'fld-phone',
    key: 'phone',
    label: 'Телефон для сертификата',
    type: 'tel',
    enabled: true,
    required: true,
    locked: true,
  }
  const name: CampaignFormField = {
    id: 'fld-name',
    key: 'name',
    label: 'Ваше имя',
    type: 'text',
    enabled: preset === 'name-phone',
    required: false,
  }
  return [
    ...(name.enabled ? [name, phone] : [phone, name]),
    {
      id: 'fld-messenger',
      key: 'messenger',
      label: 'Telegram или MAX',
      type: 'text',
      enabled: false,
      required: false,
    },
    {
      id: 'fld-email',
      key: 'email',
      label: 'Электронная почта',
      type: 'email',
      enabled: false,
      required: false,
    },
    {
      id: 'fld-visit',
      key: 'visit_type',
      label: 'Уже были в Re’Me?',
      type: 'select',
      options: ['Первичный визит', 'Постоянный пациент'],
      enabled: false,
      required: false,
    },
  ]
}

export function buildDefaultAppearance(
  presetId: PresetId,
  mechanic: Mechanic = 'wheel'
): AppearanceConfig {
  return appearanceConfigSchema.parse({
    mechanic,
    ...mechanicCopy[mechanic],
    rimStyle: getPresetById(presetId).rimStyle,
    ...(mechanic === 'quiz' && { quiz: starterQuiz(), pageLayout: 'spin_first' }),
  })
}

export function buildDefaultLegal(): LegalConfig {
  return legalConfigSchema.parse({})
}

export function buildDefaultResult(sqnsUrl?: string): ResultConfig {
  return resultConfigSchema.parse({
    sqnsBookingUrl: sqnsUrl || '',
  })
}

export function buildStarterSectors(
  presetId: PresetId,
  mechanic: Mechanic = 'wheel'
): SectorEditorInput[] {
  const gifts = starterGifts(presetId)
  return mechanic === 'invite'
    ? gifts.filter((gift) => gift.prizeType === 'FREE_SERVICE_OR_GIFT')
    : gifts
}

function starterGifts(presetId: PresetId): SectorEditorInput[] {
  const colors = wheelColors(getPresetById(presetId).wheel, 6)
  const massage = '45 минут авторского массажа лица, шеи и декольте'
  return [
    {
      displayOrder: 0,
      status: 'ACTIVE',
      shortLabel: '6 000 ₽',
      quizAnswers: ['new', 'doctor', 'later'],
      shortSublabel: 'BELLARTI',
      fullTitle: 'Сертификат 6 000 ₽ на процедуру BELLARTI «Белая коза»',
      serviceLine: 'на процедуру BELLARTI «Белая коза»',
      colorHex: colors[0]!,
      prizeType: 'FIXED_DISCOUNT',
      prizeValue: '6000',
      minCheckRub: 18000,
      maxDiscountRub: null,
      eligibleServices: 'BELLARTI «Белая коза»',
      weight: 8,
      stockCap: 10,
      issuedCount: 0,
      codeMode: 'AUTO_GENERATED',
      codePrefix: 'REME-',
      staticCode: null,
      lowStockThreshold: 3,
      resultHeadlineOverride: '',
      resultDescriptionOverride: '',
      sqnsUrlOverride: '',
    },
    {
      displayOrder: 1,
      status: 'ACTIVE',
      shortLabel: '4 000 ₽',
      quizAnswers: ['care', 'doctor', 'month'],
      shortSublabel: 'BELLARTI',
      fullTitle: 'Сертификат 4 000 ₽ на процедуру BELLARTI «Белая коза»',
      serviceLine: 'на процедуру BELLARTI «Белая коза»',
      colorHex: colors[1]!,
      prizeType: 'FIXED_DISCOUNT',
      prizeValue: '4000',
      minCheckRub: 12000,
      maxDiscountRub: null,
      eligibleServices: 'BELLARTI «Белая коза»',
      weight: 14,
      stockCap: 25,
      issuedCount: 0,
      codeMode: 'AUTO_GENERATED',
      codePrefix: 'REME-',
      staticCode: null,
      lowStockThreshold: 5,
      resultHeadlineOverride: '',
      resultDescriptionOverride: '',
      sqnsUrlOverride: '',
    },
    {
      displayOrder: 2,
      status: 'ACTIVE',
      shortLabel: 'Массаж',
      quizAnswers: ['rest', 'hands', 'soon'],
      shortSublabel: '45 минут',
      fullTitle: `${massage} в подарок`,
      serviceLine: `${massage} в подарок`,
      colorHex: colors[2]!,
      prizeType: 'FREE_SERVICE_OR_GIFT',
      benefitKind: 'GIFT',
      valuationRub: 2500,
      prizeValue: massage,
      minCheckRub: null,
      maxDiscountRub: null,
      eligibleServices: 'Авторский массаж лица, шеи и декольте',
      weight: 18,
      stockCap: 15,
      issuedCount: 0,
      codeMode: 'AUTO_GENERATED',
      codePrefix: 'REME-',
      staticCode: null,
      lowStockThreshold: 3,
      resultHeadlineOverride: '',
      resultDescriptionOverride: '',
      sqnsUrlOverride: '',
    },
    {
      displayOrder: 3,
      status: 'ACTIVE',
      shortLabel: '3 000 ₽',
      quizAnswers: ['care', 'doctor', 'soon'],
      shortSublabel: 'инъекции',
      fullTitle: 'Сертификат 3 000 ₽ на инъекционную косметологию',
      serviceLine: 'на инъекционную косметологию в Re’Me Clinic',
      colorHex: colors[3]!,
      prizeType: 'FIXED_DISCOUNT',
      prizeValue: '3000',
      minCheckRub: 10000,
      maxDiscountRub: null,
      eligibleServices: 'Инъекционные процедуры клиники',
      weight: 22,
      stockCap: null,
      issuedCount: 0,
      codeMode: 'AUTO_GENERATED',
      codePrefix: 'REME-',
      staticCode: null,
      lowStockThreshold: 5,
      resultHeadlineOverride: '',
      resultDescriptionOverride: '',
      sqnsUrlOverride: '',
    },
    {
      displayOrder: 4,
      status: 'ACTIVE',
      shortLabel: '−10%',
      quizAnswers: ['new', 'device', 'month'],
      shortSublabel: 'Morpheus8',
      fullTitle: 'Скидка 10% на RF-лифтинг Morpheus8',
      serviceLine: 'на аппаратный RF-лифтинг Morpheus8',
      colorHex: colors[4]!,
      prizeType: 'PERCENT_DISCOUNT',
      prizeValue: '10',
      minCheckRub: null,
      maxDiscountRub: null,
      eligibleServices: 'Аппаратный RF-лифтинг Morpheus8',
      weight: 20,
      stockCap: null,
      issuedCount: 0,
      codeMode: 'AUTO_GENERATED',
      codePrefix: 'REME-',
      staticCode: null,
      lowStockThreshold: 5,
      resultHeadlineOverride: '',
      resultDescriptionOverride: '',
      sqnsUrlOverride: '',
    },
    {
      displayOrder: 5,
      status: 'ACTIVE',
      shortLabel: '1 500 ₽',
      quizAnswers: ['care', 'hands', 'soon'],
      shortSublabel: 'уход Re’Me',
      fullTitle: 'Сертификат 1 500 ₽ на уходовые процедуры Re’Me Clinic',
      serviceLine: 'на уходовые процедуры Re’Me Clinic',
      colorHex: colors[5]!,
      prizeType: 'FIXED_DISCOUNT',
      prizeValue: '1500',
      minCheckRub: null,
      maxDiscountRub: null,
      eligibleServices: 'Уходовые программы и диагностика',
      weight: 18,
      stockCap: null,
      issuedCount: 0,
      codeMode: 'AUTO_GENERATED',
      codePrefix: 'REME-',
      staticCode: null,
      lowStockThreshold: 5,
      resultHeadlineOverride: '',
      resultDescriptionOverride: '',
      sqnsUrlOverride: '',
    },
  ]
}

export interface AdminCampaignDetailDTO {
  availableBots?: import('../domain/gift-delivery').BotChannel[]
  dataRetentionDays: number
  id: string
  status: CampaignStatus
  isArchived: boolean
  publishedRevision: number | null
  publishedAtMs: number | null
  updatedAtMs: number
  updatedAtLabel: string
  startsAtLabel: string
  endsAtLabel: string
  expiresDisplay: string
  spinsCount: number
  redeemedCount: number
  failedTelegramCount: number
  hasPendingDraft: boolean
  /** The active editor payload (pending draft if present, else live published config) */
  editor: CampaignEditorPayload
  /** Live published payload (always reflects what /c/:slug renders when ACTIVE) */
  live: CampaignEditorPayload
}

export type AdminCampaignDetailResponse = { campaign: AdminCampaignDetailDTO }
