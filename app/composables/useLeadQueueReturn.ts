interface LeadQueueReturn {
  sourcePath: string
  selectedId: string
  search: string
  campaignId: string
  status: string
  followUp: string
  onlyTgFailed: boolean
  page: number
  filtersOpen: boolean
  scrollY: number
}

// Lives only in the current app instance during a list → detail → list visit.
export function useLeadQueueReturn() {
  return useState<LeadQueueReturn | null>('lead-queue-return', () => null)
}
