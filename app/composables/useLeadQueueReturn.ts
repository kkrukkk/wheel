import type { LeadPeriod } from '~~/shared/schemas/admin'

export interface LeadQueueFilters {
  campaignId: string
  statusFilter: string
  followUpFilter: string
  visitedOnly: boolean
  onlyTgFailed: boolean
  period: LeadPeriod
  invalidLink: boolean
}

interface LeadQueueReturn {
  sourcePath: string
  selectedId: string
  search: string
  filters: LeadQueueFilters
  page: number
  filtersOpen: boolean
  scrollY: number
}

// Lives only in the current app instance during a list → detail → list visit.
export function useLeadQueueReturn() {
  return useState<LeadQueueReturn | null>('lead-queue-return', () => null)
}
