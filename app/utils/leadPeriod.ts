import { formatDateRangeCompact } from '~~/shared/constants/presets'
import { formatMskDateYmdToRu } from '~~/shared/domain/msk'
import type { LeadListItemDTO, LeadPeriod } from '~~/shared/schemas/admin'

export const leadDates = {
  issued: { label: 'Выдача', column: 'Выдан', field: 'issuedAtMsk' },
  redeemed: { label: 'Погашение', column: 'Погашен', field: 'redeemedAtMsk' },
  expires: { label: 'Окончание срока', column: 'Срок до', field: 'expiresAtMsk' },
} as const

export function hasLeadPeriod(period: LeadPeriod) {
  return period.dateBy !== 'issued' || !!period.from || !!period.to
}

export function leadEventTime(lead: LeadListItemDTO, dateBy: LeadPeriod['dateBy']) {
  return lead[leadDates[dateBy].field] ?? '—'
}

export function periodDates({ from, to }: Pick<LeadPeriod, 'from' | 'to'>) {
  if (!from) return to ? 'по ' + formatMskDateYmdToRu(to) : 'Всё время'
  if (!to) return 'с ' + formatMskDateYmdToRu(from)
  if (from === to) return formatMskDateYmdToRu(from)
  return formatDateRangeCompact(formatMskDateYmdToRu(from), formatMskDateYmdToRu(to))
}
