export interface JourneyCohort {
  mode: 'form_first' | 'spin_first'
  entries: number
  focused: number
  inputs: number
  errors: number
  rejected: number
  spins: number
  respins: number
  issued: number
  landed: number
  shown: number
  copied: number
  downloaded: number
  clicks: number
  contacted: number
  bookings: number
  visits: number
  mature: number
  visits30: number
  redeemed: number
  unresolved: number
  withdrawn: number
}

export const VISIT_WINDOW_MS = 30 * 86_400_000

export interface LayoutComparison {
  revision: number
  mode: JourneyCohort['mode']
  entries: number
  issued: number
  redeemed: number
}

export interface AnalyticsResponse {
  comparisons: LayoutComparison[]
  window: { fromMs: number | null; toMs: number | null; asOfMs: number }
  cohorts: JourneyCohort[]
  untrackedEntries: number
  hasData: boolean
  kpis: {
    cohortIssued: number
    cohortRedeemed: number
    bookings: number
    visits: number
    views: number
    issued: number
    wheelSpins: number
    sqnsClicks: number
    redeemed: number
  }
  outcomes: { active: number; expired: number; voided: number }
  utmBreakdown: Array<{
    source: string
    spins: number
    redeemed: number
    sharePct: number
    redeemPct: number
  }>
  deviceSplit: Array<{
    key: 'mobile' | 'tablet' | 'desktop' | 'unknown'
    label: string
    count: number
    pct: number
  }>
  /** Certificates by how they were claimed. Bots also count links opened without a gift. */
  giftChannels: Array<{
    channel: 'phone' | 'telegram' | 'max'
    issued: number
    redeemed: number
    /** Entries in the period that opened this bot and got no certificate; null for the phone. */
    abandoned: number | null
  }>
  /** Issued by issue date and redeemed by redemption date, MSK, with empty buckets kept. */
  timeline: {
    unit: 'day' | 'week'
    /** Only the latest weeks are kept for a long range. */
    truncated: boolean
    redeemedTotal: number
    buckets: Array<{ fromYmd: string; issued: number; redeemed: number }>
  }
  prizeScopeCampaignName: string
  prizeDistribution: Array<{
    id: string
    colorHex: string
    label: string
    fullTitle: string
    issuedInPeriod: number
    totalIssued: number
    stockCap: number | null
    lowStockThreshold: number
    redeemed: number
    redeemPct: number
    sharePct: number
  }>
}
