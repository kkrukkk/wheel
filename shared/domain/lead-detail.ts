import type { GiftChannel } from './gift-delivery'
import type { EntitlementEffectiveStatus, FollowUpStatus } from '../constants/domain'
import type { InviteEvent } from '../schemas/campaign'
import type { EntitlementViewDTO } from '../schemas/public'

export type CertificateConditions = Pick<
  EntitlementViewDTO,
  | 'benefitLabel'
  | 'eligibleServices'
  | 'minCheckRub'
  | 'maxDiscountRub'
  | 'minAge'
  | 'singleUse'
  | 'nonStackable'
  | 'patientEligibility'
  | 'stackableWithLoyalty'
  | 'transferability'
>

export interface LeadDetailDTO extends CertificateConditions {
  leadId: string
  opaqueId: string
  entitlementId: string
  campaignId: string
  campaignName: string
  campaignSlug: string
  campaignStatus: string
  customerName: string
  canonicalPhone: string
  phoneFormatted: string
  /** How the guest claimed the gift; null once the lead is erased. */
  giftChannel: GiftChannel | null
  email: string
  messenger: string
  visitType: string
  prizeNominal: string
  prizeTitle: string
  event: InviteEvent | null
  code: string
  codeMode: 'AUTO_GENERATED' | 'STATIC'
  status: EntitlementEffectiveStatus
  followUpStatus: FollowUpStatus
  staffNote: string
  issuedAtMsk: string
  expiresAtMs: number
  expiresAtMsk: string
  originalExpiresAtMsk: string
  redeemedAtMsk: string | null
  redeemedBy: string | null
  redemptionNote: string | null
  voidedAtMsk: string | null
  voidedBy: string | null
  voidReason: string | null
  isErased: boolean
  /** The staff bot has a token and at least one enabled chat. */
  telegramConfigured: boolean
  erasedAtMsk: string | null
  attribution: {
    utmSource: string
    utmMedium: string
    utmCampaign: string
    entryUrl: string
    deviceType: string
  }
  consentSnapshot: {
    consentSource?: 'web' | 'telegram' | 'max'
    pdnAccepted: boolean
    marketingAccepted: boolean
    pdnConsentText: string
    marketingConsentText: string
    marketingChangedAtMsk: string | null
    pdnConsentUrl: string
    privacyPolicyUrl: string
    advertisingConsentUrl: string
    policySha256: string
    documents: Array<{ label: string; content: string }>
    capturedAtMsk: string
    ipAddress: string
    userAgent: string
  }
  deliveries: Array<{
    id: string
    eventType: string
    chatId: string
    status: string
    attemptCount: number
    maxAttempts: number
    sentAtMsk: string | null
    updatedAtMsk: string
    lastError: string | null
  }>
  audit: Array<{
    id: number
    category: string
    action: string
    actorName: string
    actorRole: string
    reason: string | null
    diff: Record<string, unknown> | null
    timestampMsk: string
  }>
}
