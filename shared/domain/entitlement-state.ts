import type { EntitlementEffectiveStatus, EntitlementStoredStatus } from '../constants/domain'

/**
 * Deterministic entitlement validity per INV-7.3 & A8:
 * EXPIRED is computed at evaluation time from stored ISSUED + inclusive expiresAtMs.
 */
export function getEffectiveEntitlementStatus(
  storedStatus: EntitlementStoredStatus,
  expiresAtMs: number,
  nowMs: number = Date.now()
): EntitlementEffectiveStatus {
  if (storedStatus === 'ISSUED' && nowMs > expiresAtMs) {
    return 'EXPIRED'
  }
  return storedStatus
}

/** Last complete Moscow day within the 366-day extension window. */
export const extensionLimitMs = (nowMs: number) => nowMs + 366 * 86_400_000

/** A8: EXTEND and VOID are allowed strictly on unredeemed ISSUED (active or expired). */
export function canExtendOrVoidEntitlement(storedStatus: EntitlementStoredStatus): boolean {
  return storedStatus === 'ISSUED'
}

/** A8: UNREDEEM is allowed strictly on REDEEMED. */
export function canUnredeemEntitlement(storedStatus: EntitlementStoredStatus): boolean {
  return storedStatus === 'REDEEMED'
}

/** What a used ticket to an event is called in the cabinet. */
export const ARRIVAL_LABEL = { redeemedLabel: 'Приход отмечен' }

export function formatEntitlementStatusRu(
  status: EntitlementEffectiveStatus | string,
  opts?: { redeemedLabel?: string; expiredLabel?: string }
): {
  label: string
  tone: 'success' | 'neutral' | 'warning' | 'danger'
} {
  switch (status) {
    case 'ISSUED':
      return { label: 'Действует', tone: 'success' }
    case 'REDEEMED':
      return { label: opts?.redeemedLabel ?? 'Погашен', tone: 'neutral' }
    case 'EXPIRED':
      return { label: opts?.expiredLabel ?? 'Истёк', tone: 'warning' }
    case 'VOIDED':
    default:
      return { label: 'Аннулирован', tone: 'danger' }
  }
}
