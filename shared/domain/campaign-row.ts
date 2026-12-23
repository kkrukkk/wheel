import type { CampaignStatus, PresetId } from '../constants/presets'
import type { CampaignEditorPayload } from '../schemas/campaign'
import type { Mechanic } from './mechanic'

/** A campaign as the lists of the workspace show it. */
export interface CampaignRow {
  id: string
  editRevision: number
  status: CampaignStatus
  issuanceWindow: 'open' | 'prestart' | 'ended'
  isArchived: boolean
  publishedRevision: number | null
  updatedAtMs: number
  updatedAtLabel: string
  startsAtLabel: string
  endsAtLabel: string
  /** Whole Moscow days left to issue gifts: 0 is the last one. Null without an end. */
  endsInDays: number | null
  expiresDisplay: string
  spinsCount: number
  redeemedCount: number
  failedTelegramCount: number
  hasPendingDraft: boolean
  hasDuplicateName: boolean
  live: Pick<CampaignEditorPayload, 'name' | 'slug'> & {
    mechanic: Mechanic
    presetId: PresetId
    rimStyle?: CampaignEditorPayload['appearance']['rimStyle']
    compareLayouts: boolean
    background: string | null
    allowRespin: boolean
    sectors: Array<
      Pick<
        CampaignEditorPayload['sectors'][number],
        | 'id'
        | 'shortLabel'
        | 'status'
        | 'colorHex'
        | 'featured'
        | 'weight'
        | 'stockCap'
        | 'issuedCount'
        | 'lowStockThreshold'
      >
    >
  }
}

/** Of the prizes at or under their own alert threshold, the one with the fewest left. */
function lowStock(sectors: CampaignRow['live']['sectors']) {
  return sectors
    .filter((s) => s.status !== 'ARCHIVED' && s.stockCap !== null)
    .map((s) => ({
      label: s.shortLabel,
      remaining: Math.max(0, (s.stockCap ?? 0) - (s.issuedCount ?? 0)),
      cap: s.stockCap ?? 0,
      threshold: s.lowStockThreshold,
    }))
    .filter((s) => s.remaining <= s.threshold)
    .sort((a, b) => a.remaining - b.remaining)[0]
}

/** What waits for a person, in the order it stops the campaign. */
export function campaignWarnings(
  row: Pick<CampaignRow, 'status' | 'issuanceWindow' | 'endsInDays' | 'hasPendingDraft'> & {
    live: Pick<CampaignRow['live'], 'sectors'>
  }
) {
  const warnings: string[] = []
  if (row.status === 'ACTIVE' || row.status === 'PAUSED') {
    if (row.issuanceWindow === 'ended') warnings.push('Срок выдачи истёк')
    const stock = lowStock(row.live.sectors)
    if (stock)
      warnings.push(
        stock.remaining === 0
          ? `Подарок «${stock.label}» закончился`
          : `«${stock.label}»: осталось ${stock.remaining} из ${stock.cap}`
      )
    if (row.issuanceWindow === 'open' && row.endsInDays !== null && row.endsInDays < 2)
      warnings.push(row.endsInDays ? 'Завтра последний день' : 'Сегодня последний день')
  }
  if (row.hasPendingDraft) warnings.push('Есть неопубликованные правки')
  return warnings
}
