import { botChannels, type GiftChannel, type GiftMethod } from '../domain/gift-delivery'
import { QUIZ_LIMITS } from '../domain/quiz'
import { z } from 'zod'
import type { CampaignStatus, EntitlementEffectiveStatus } from '../constants/domain'
import type { CampaignFormFieldView, HeaderStyle, WheelRimStyle } from '../constants/presets'
import type { InviteEvent, QuizQuestion } from './campaign'

const journeyFields = {
  journey: z.uuid().optional(),
  untracked: z.boolean().optional(),
}

export const publicSpinRequestSchema = z.object({
  revision: z.number().int().positive(),
  ...journeyFields,
  selection: z.object({ sectorId: z.string().max(64), respun: z.boolean() }).optional(),
  idempotencyKey: z.string().trim().min(16, 'Некорректный ключ идемпотентности').max(128),
  phone: z.string().trim().min(6, 'Введите номер телефона').max(32),
  name: z.string().trim().max(120).optional().default(''),
  email: z.string().trim().max(160).optional().default(''),
  messenger: z.string().trim().max(120).optional().default(''),
  visitType: z.string().trim().max(120).optional().default(''),
  pdnConsent: z.literal(true, {
    error: 'Необходимо согласие на обработку персональных данных',
  }),
  /** Hidden honeypot input — must remain empty (ADR-008) */
  companyWebsite: z.string().max(200).optional().default(''),
  /** Optional ALTCHA PoW payload (when ALTCHA_ENABLED=true) */
  altchaPayload: z.string().max(4096).optional(),
  attribution: z
    .object({
      utmSource: z.string().trim().max(120).optional(),
      utmMedium: z.string().trim().max(120).optional(),
      utmCampaign: z.string().trim().max(120).optional(),
      utmContent: z.string().trim().max(120).optional(),
      utmTerm: z.string().trim().max(120).optional(),
      yclid: z.string().trim().max(120).optional(),
      gclid: z.string().trim().max(120).optional(),
      fbclid: z.string().trim().max(120).optional(),
      rbClickid: z.string().trim().max(120).optional(),
      ymUid: z.string().trim().max(120).optional(),
      entryUrl: z.string().trim().max(500).optional(),
      referrer: z.string().trim().max(500).optional(),
      deviceType: z.enum(['mobile', 'tablet', 'desktop']).optional(),
    })
    .optional(),
})

export const giftLinkSchema = publicSpinRequestSchema
  .pick({
    revision: true,
    journey: true,
    untracked: true,
    attribution: true,
    companyWebsite: true,
    altchaPayload: true,
  })
  .extend({
    // Older pages may still send this flag. Issuance only accepts a bot callback.
    pdnConsent: z.literal(true).optional(),
    channel: z.enum(botChannels),
    selection: publicSpinRequestSchema.shape.selection.unwrap(),
  })
  .strict()
export type GiftLinkRequest = z.infer<typeof giftLinkSchema>

export const attemptSchema = z.object({
  revision: z.number().int().positive(),
  action: z.enum(['draw', 'respin', 'restore']),
  companyWebsite: z.string().max(200).optional().default(''),
  ...journeyFields,
  phone: z.string().max(32).optional(),
  pdnConsent: z.literal(true).optional(),
  altchaPayload: z.string().max(4096).optional(),
  /** «Подбор»: one answer to every question. They choose the gift and are not kept anywhere. */
  answers: z.array(z.string().max(36)).max(QUIZ_LIMITS.questions.max).optional(),
})
export type PrizeSelection = NonNullable<z.infer<typeof publicSpinRequestSchema>['selection']>

export interface PrizeLanding {
  winningSectorId: string
  landingOffsetRatio: number
}
export interface HeldPrize extends PrizeLanding {
  /** Present only while both results are reserved. The outer landing is the most recent. */
  firstPrize?: PrizeLanding
  respun: boolean
  expiresAtMs: number
  canRespin: boolean
}
export const publicEventRequestSchema = z.object({
  eventType: z.enum([
    'wheel_open',
    'wheel_spin',
    'sqns_booking_click',
    'clinic_call',
    'form_focus',
    'form_start',
    'form_error',
    'wheel_landed',
    'certificate_shown',
    'code_copied',
    'certificate_download',
  ]),
  ...journeyFields,
  revision: z.number().int().positive().optional(),
  errorKind: z.enum(['phone', 'name', 'email', 'messenger', 'visit_type', 'pdn']).optional(),
  deviceType: z.enum(['mobile', 'tablet', 'desktop']).optional(),
  readyMs: z.number().int().min(0).max(60_000).optional(),
  compact: z.boolean().optional(),
})

export type PublicEvent = z.infer<typeof publicEventRequestSchema>['eventType']

export interface PublicSectorDTO {
  benefitLabel?: string
  id: string
  featured?: boolean
  displayOrder: number
  shortLabel: string
  shortSublabel?: string
  fullTitle: string
  serviceLine: string
  colorHex: string
  iconPath: string | null
  isDepleted: boolean
  eligibleServices: string
  maxDiscountRub?: number | null
  minCheckRub: number | null
}

/** The participant withdraws certificate reminders (advertising consent, 38-FZ Art. 18). */
export const publicReminderConsentSchema = z.strictObject({
  entitlementId: z.uuid(),
  enabled: z.literal(false),
})

export interface EntitlementViewDTO {
  benefitLabel?: string
  patientEligibility?: 'ALL' | 'NEW_ONLY' | 'EXISTING_ONLY'
  stackableWithLoyalty?: boolean
  id: string
  organizerLegalLine?: string
  rulesSummaryText?: string

  rulesUrl?: string
  opaqueLookupToken: string
  sectorId: string
  shortLabel: string
  serviceLine: string
  fullTitle: string
  eligibleServices: string
  maxDiscountRub?: number | null
  minCheckRub: number | null
  prizeType: 'FIXED_DISCOUNT' | 'PERCENT_DISCOUNT' | 'FREE_SERVICE_OR_GIFT'
  code: string
  codeMode: 'AUTO_GENERATED' | 'STATIC'
  status: EntitlementEffectiveStatus
  expiresAtMs: number
  expiresAtMskLabel: string
  originalExpiresAtMskLabel: string
  redeemedAtMskLabel: string | null
  /** The date and the place this guest was given: later edits of the campaign do not move them. */
  event?: InviteEvent | null
  revision?: number
  resultHeadline: string
  resultDescription: string
  resultImagePath: string | null
  bookingLabel?: string
  sqnsBookingUrl: string
  minAge: number
  singleUse: boolean
  nonStackable: boolean
  transferability: 'PHONE_BOUND' | 'TRANSFERABLE' | 'CODE_BOUND'
  phoneProvided?: boolean
  giftChannel?: GiftChannel
  /** The participant agreed to reminder calls with the current consent text. */
  remindersEnabled: boolean
}

export interface PublicCampaignDTO {
  id: string
  slug: string
  name: string
  status: CampaignStatus
  publicState: 'wheel' | 'prestart' | 'paused' | 'ended' | 'exhausted'
  isGuaranteedPrize: boolean
  startsAtMs: number | null
  endsAtMs: number | null
  startsAtLabel: string
  endsAtLabel: string
  revision: number
  updatedAtMs: number
  countdownLabel: string
  expiresDisplay: string
  showCountdown: boolean
  exhaustedSectorMode: 'MARK_DEPLETED' | 'AUTO_HIDE'
  event: InviteEvent | null
  themePreset: string
  appearance: {
    mechanic: import('../domain/mechanic').Mechanic
    textMode: import('../domain/wheel').WheelTextMode
    headerStyle: HeaderStyle
    rimStyle: WheelRimStyle
    availableBots?: (typeof botChannels)[number][]
    giftMethod: GiftMethod
    botPhoneRequired: boolean
    allowRespin: boolean
    compareLayouts: boolean
    pageLayout: 'form_first' | 'spin_first'
    quiz?: QuizQuestion[]
    headline: string
    ctaLabel: string
    showLogo: boolean
    backgroundImagePath: string | null
    logoImagePath: string | null
    ogImagePath: string | null
    metaTitle: string
    metaDescription: string
  }
  formFields: CampaignFormFieldView[]
  legal: {
    patientEligibility: 'ALL' | 'NEW_ONLY' | 'EXISTING_ONLY'
    stackableWithLoyalty: boolean
    pdnConsentUrl: string
    rulesUrl: string
    organizerLegalLine: string
    minAge: number
    singleUse: boolean
    nonStackable: boolean
    transferability: 'PHONE_BOUND' | 'TRANSFERABLE'
    rulesSummaryText: string
  }
  result: {
    resultHeadline: string
    resultDescription: string
    sqnsBookingUrl: string
    customEndedHeadline: string
    customEndedDescription: string
  }
  sectors: PublicSectorDTO[]
  analytics: {
    yandexMetricaId: string
    vkPixelId: string
  }
  /** The clinic has at least one review page to show after the visit. */
  reviews: boolean
  altchaEnabled: boolean
}
