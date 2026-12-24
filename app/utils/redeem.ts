import type { EntitlementEffectiveStatus } from '~~/shared/constants/domain'
import type { CertificateConditions } from '~~/shared/domain/lead-detail'
import type { InviteEvent } from '~~/shared/schemas/campaign'

/** One certificate as `/api/admin/redeem/lookup` returns it. */
export interface RedeemLookupItem extends CertificateConditions {
  entitlementId: string
  leadOpaqueId: string
  campaignId: string
  campaignName: string
  campaignSlug: string
  customerName: string
  canonicalPhone: string
  phoneFormatted: string
  prizeNominal: string
  prizeTitle: string
  /** The guest comes to an event: the desk marks her arrival. */
  event: InviteEvent | null
  code: string
  codeMode: 'AUTO_GENERATED' | 'STATIC'
  status: EntitlementEffectiveStatus
  expiresAtMs: number
  expiresAtMsk: string
  originalExpiresAtMsk: string
  redeemedAtMsk: string | null
  redeemedBy: string | null
  redemptionNote: string | null
  voidReason: string | null
  staffNote: string
}

export interface RedeemLookupResponse {
  query: string
  testCodeRejected: boolean
  requirePhoneForStaticCode: boolean
  candidates?: Array<
    Pick<
      RedeemLookupItem,
      'entitlementId' | 'campaignName' | 'prizeNominal' | 'expiresAtMsk' | 'status'
    > & { phoneSuffix: string; codeSuffix: string; issuedAtMsk: string }
  >
  /** Masked rows that require a more precise search before they can open. */
  ambiguousIds?: string[]
  /** More certificates match than the list shows. */
  truncated?: boolean
  matches: RedeemLookupItem[]
  /** The clinic has review pages: a used certificate offers the QR. */
  reviews: boolean
}
