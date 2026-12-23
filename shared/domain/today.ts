import type { CampaignRow } from './campaign-row'

/** Why a guest stands in the call queue, in the order the clinic calls. */
export type CallReason = 'fresh' | 'expiring' | 'waiting' | 'missed'

export interface TodayCall {
  opaqueId: string
  name: string
  /** E.164, for the tel: link. */
  phone: string
  gift: string
  campaign: string
  reason: CallReason
  issuedAtMs: number
  expiresAtMs: number
}

type DayPair = { today: number; yesterday: number }
export interface TodayReport {
  nowMs: number
  entries: DayPair
  issued: DayPair
  redeemed: DayPair
  calls: TodayCall[]
  callsTotal: number
  /** Running and paused promotions, with the gifts each has issued today. */
  campaigns: (CampaignRow & { issuedToday: number })[]
}
