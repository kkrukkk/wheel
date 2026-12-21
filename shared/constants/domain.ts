export const STAFF_ROLES = ['admin_marketer', 'reception'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]
export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  admin_marketer: 'Администратор',
  reception: 'Ресепшн',
}

export const CAMPAIGN_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED'] as const
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]

export const EXHAUSTED_SECTOR_MODES = ['MARK_DEPLETED', 'AUTO_HIDE'] as const
export type ExhaustedSectorMode = (typeof EXHAUSTED_SECTOR_MODES)[number]

export const COOLDOWN_MODES = ['INDEPENDENT', 'CLINIC_COOLDOWN_DAYS'] as const
export type CooldownMode = (typeof COOLDOWN_MODES)[number]

/** Both gifts share the deadline of the original reservation. */
export const PRIZE_HOLD_MS = 5 * 60_000

export const VALIDITY_MODES = ['FIXED_DATE', 'RELATIVE_DAYS'] as const
export type ValidityMode = (typeof VALIDITY_MODES)[number]

export const PRIZE_TYPES = ['FIXED_DISCOUNT', 'PERCENT_DISCOUNT', 'FREE_SERVICE_OR_GIFT'] as const
export type PrizeType = (typeof PRIZE_TYPES)[number]

export const CODE_MODES = ['AUTO_GENERATED', 'STATIC'] as const
export type CodeMode = (typeof CODE_MODES)[number]

export type EntitlementStoredStatus = 'ISSUED' | 'REDEEMED' | 'VOIDED'

export type EntitlementEffectiveStatus = EntitlementStoredStatus | 'EXPIRED'

export const FOLLOW_UP_STATUSES = ['NEW', 'CONTACTED', 'BOOKED', 'WON', 'LOST'] as const
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number]

// Keep the visible label, its link and the stored consent proof in sync. One quiet line on the
// form; the consent document behind the link names the operator and links the privacy policy.
export const PDN_CONSENT = {
  beforeLink: 'Даю согласие на ',
  consentLink: 'обработку данных',
} as const

export const CHAT_CONSENT = {
  accept: 'Согласиться и продолжить',
  decline: 'Отказаться',
} as const

export function chatConsentText(withPhone: boolean) {
  const data = withPhone
    ? 'идентификатор вашего аккаунта в чате и номер телефона'
    : 'идентификатор вашего аккаунта в чате'
  return `Для выдачи подарка Re’Me Clinic использует ${data}. Нажимая «${CHAT_CONSENT.accept}», вы даёте согласие на обработку персональных данных.`
}

/** The clinic consent page used when a campaign has no address of its own. */
export const DEFAULT_PDN_CONSENT_URL = 'https://reme-clinic.ru/personal-data-consent'

// The voluntary callback request is the action itself. Record exactly the label the guest pressed.
export const MARKETING_CONSENT = 'Напомнить о подарке звонком'

export type AuditCategory = 'CONFIG' | 'ENTITLEMENT' | 'ACCESS' | 'AUTH'

/** 32-character unambiguous code alphabet (excludes 0, O, 1, I, l) per INV-3.2 / A11 */
export const UNAMBIGUOUS_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const MIN_AUTO_CODE_RANDOM_LENGTH = 8

export const RESERVED_SLUGS = new Set([
  'admin',
  'api',
  'auth',
  'c',
  'healthz',
  'uploads',
  'assets',
  '_nuxt',
  'prototype',
])

export const OPERATION_REASONS = [
  'Ошибка оператора',
  'По просьбе гостя',
  'Изменение условий',
] as const
export const REDEMPTION_NOTES = [
  'Условия проверены',
  'Подтверждено администратором',
  'Код предъявлен гостем',
] as const
export const CONTACT_NOTES = [
  'Перезвонить позднее',
  'Ожидает подтверждения',
  'Свяжется самостоятельно',
  'Не дозвонились',
  'Договорились о записи',
] as const
