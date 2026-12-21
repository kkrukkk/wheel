import type { GiftChannel } from '../domain/gift-delivery'
import { z } from 'zod'
import { normalizePhoneToE164 } from '../domain/phone'
import { normalizeTelegramChatIds } from '../domain/telegram'
import {
  type EntitlementEffectiveStatus,
  type FollowUpStatus,
  CONTACT_NOTES,
  OPERATION_REASONS,
  REDEMPTION_NOTES,
  FOLLOW_UP_STATUSES,
  STAFF_ROLES,
} from '../constants/domain'

export const redeemEntitlementSchema = z.object({
  note: z
    .enum(['', ...REDEMPTION_NOTES])
    .optional()
    .default(''),
})

export const extendEntitlementSchema = z.object({
  newExpiresDate: z.string().trim().min(8, 'Укажите новую дату окончания').max(20),
  reason: z.enum(OPERATION_REASONS),
})

export const voidEntitlementSchema = z.object({
  reason: z.enum(OPERATION_REASONS),
})

export const unredeemEntitlementSchema = z.object({
  reason: z.enum(OPERATION_REASONS),
})

export const updateLeadFollowUpSchema = z.object({
  followUpStatus: z.enum(FOLLOW_UP_STATUSES).optional(),
  followUpNote: z.enum(['', ...CONTACT_NOTES]).optional(),
})

export const settingsRevisionSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
})

export const updateClinicSettingsSchema = settingsRevisionSchema.extend({
  telegramEnabled: z.boolean().optional(),
  telegramChatIds: z
    .array(
      z
        .string()
        .trim()
        .regex(
          /^(-?\d{5,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/,
          'Chat ID — число (например, -1001234567890) или @имя_канала'
        )
    )
    .max(10)
    .transform(normalizeTelegramChatIds)
    .optional(),
  yandexMetricaId: z
    .string()
    .trim()
    .regex(/^\d{0,12}$/, 'Номер счётчика Метрики — только цифры')
    .optional(),
  vkPixelId: z
    .string()
    .trim()
    .regex(/^\d{0,32}$/, 'Номер пикселя VK — только цифры')
    .optional(),
  defaultSqnsBookingUrl: z.string().trim().max(500).optional(),
  clinicIpAllowlist: z.string().trim().max(1000).optional(),
  dataRetentionDays: z.number().int().min(30).max(3650).optional(),
})

const staffPassword = z
  .string()
  .min(12, 'Пароль должен содержать не менее 12 символов')
  .max(128, 'Пароль не может быть длиннее 128 символов')
  .refine((password) => !!password.trim(), 'Пароль не может состоять только из пробелов')

export const createStaffSchema = z.strictObject({
  name: z.string().trim().min(2, 'Укажите имя сотрудника (от 2 символов)').max(120),
  email: z.string().trim().email('Некорректный email').max(160),
  role: z.enum(STAFF_ROLES),
  password: staffPassword,
})

export const updateStaffSchema = z
  .strictObject({
    name: z.string().trim().min(2).max(120).optional(),
    role: z.enum(STAFF_ROLES).optional(),
    isActive: z.boolean().optional(),
    newPassword: staffPassword.optional(),
  })
  .refine(
    (change) => Object.values(change).some((value) => value !== undefined),
    'Укажите изменения.'
  )

export const dsarPhoneLookupSchema = z.object({
  phone: z
    .string()
    .trim()
    .max(32)
    .transform((raw, ctx) => {
      const phone = normalizePhoneToE164(raw)
      if (phone) return phone
      ctx.addIssue({ code: 'custom', message: 'Введите полный номер телефона пациента.' })
      return z.NEVER
    }),
})

export const dsarEraseByPhoneSchema = dsarPhoneLookupSchema.extend({
  confirmVoidActive: z.literal(true, {
    error: 'Подтвердите удаление данных и аннулирование сертификатов.',
  }),
  previewRevision: z.string().regex(/^[a-f0-9]{64}$/, 'Повторите поиск по номеру перед удалением.'),
})

export interface LeadListItemDTO {
  leadId: string
  opaqueId: string
  entitlementId: string
  campaignId: string
  campaignName: string
  campaignSlug: string
  customerName: string
  canonicalPhone: string
  phoneFormatted: string
  /** How the guest claimed the gift; null once the lead is erased. */
  giftChannel: GiftChannel | null
  email: string
  messenger: string
  prizeNominal: string
  benefitKind: string
  valuationRub: number | null
  prizeTitle: string
  eligibleServices: string
  minCheckRub: number | null
  code: string
  codeMode: 'AUTO_GENERATED' | 'STATIC'
  status: EntitlementEffectiveStatus
  followUpStatus: FollowUpStatus
  staffNote: string
  issuedAtMsk: string
  expiresAtMsk: string
  redeemedAtMsk: string | null
  redeemedBy: string | null
  voidReason: string | null
  telegramStatus: 'SENT' | 'FAILED' | 'PENDING' | 'CANCELLED' | 'NONE'
  utmSource: string
  utmMedium: string
  utmCampaign: string
  deviceType: string
  isErased: boolean
}
