import type { WheelRimStyle } from '../../shared/constants/presets'
import { appearanceConfigSchema } from '../../shared/schemas/campaign'
import type { SqliteClient } from '../db/client'
import {
  DAY_MS,
  formatMskDateTimeRu,
  formatMskDateRu,
  formatMskDateYmd,
  mskDateStartMs,
} from '../../shared/domain/msk'
import type { CampaignRow } from '../../shared/domain/campaign-row'
import {
  campaignEndLabel,
  campaignEndMs,
  issuanceWindow,
  formatValidityDisplay,
  normalizePresetId,
  type DbCampaignRow,
} from './campaign-mapper'

interface CampaignListQuery {
  page?: number
  status?: DbCampaignRow['status'] | 'ALL' | 'ARCHIVED'
  q?: string
}

const pageSize = 20
// A damaged offer must remain reachable in the editor, even when public participation is paused.
const appearanceJson =
  'CASE WHEN json_valid(appearance_config_json) THEN appearance_config_json END'
const matchesSearch = "(@q='' OR instr(ulower(name),@q)>0 OR instr(slug,@q)>0)"

/** Whole Moscow days up to the last one: 0 while it goes on. */
const daysLeft = (end: number | null, today: number) =>
  end === null ? null : Math.max(0, Math.floor((end - today) / DAY_MS))

export function listAdminCampaigns(
  sqlite: SqliteClient,
  query: CampaignListQuery = {},
  nowMs = Date.now()
) {
  const status = query.status ?? 'ALL'
  const q = (query.q ?? '').toLocaleLowerCase('ru-RU')
  const counts = { ALL: 0, ACTIVE: 0, DRAFT: 0, PAUSED: 0, ENDED: 0, ARCHIVED: 0 }
  const groups = sqlite
    .prepare(
      "SELECT CASE WHEN is_archived THEN 'ARCHIVED' ELSE status END AS bucket, count(*) AS n FROM campaigns WHERE " +
        matchesSearch +
        ' GROUP BY bucket'
    )
    .all({ q }) as Array<{ bucket: keyof typeof counts; n: number }>
  for (const group of groups) {
    counts[group.bucket] = group.n
    if (group.bucket !== 'ARCHIVED') counts.ALL += group.n
  }
  const total = counts[status]
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(query.page ?? 1, totalPages)
  // Restrict both aggregates to the requested page before touching the larger tables.
  const rows = sqlite
    .prepare(
      `WITH visible AS MATERIALIZED (
    SELECT id,slug,name,status,is_archived,updated_at_ms,starts_at_ms,ends_at_ms,offer_revision,edit_revision,published_at_ms,theme_preset,
      json_extract(${appearanceJson},'$.backgroundImagePath') AS backdrop,
      json_extract(${appearanceJson},'$.mechanic') AS mechanic,
      json_extract(${appearanceJson},'$.rimStyle') AS rimStyle,
      json_extract(${appearanceJson},'$.compareLayouts') AS comparison,
      json_extract(${appearanceJson},'$.allowRespin') AS respin,
      pending_draft_json IS NOT NULL AS pending,validity_mode,validity_fixed_date,validity_relative_days,redemption_hard_cutoff_date,appearance_config_json,
      CASE status WHEN 'ACTIVE' THEN 0 WHEN 'PAUSED' THEN 1 WHEN 'DRAFT' THEN 2 ELSE 3 END AS priority
    FROM campaigns
    WHERE is_archived=(@status='ARCHIVED') AND (@status IN ('ARCHIVED','ALL') OR status=@status)
      AND ${matchesSearch}
    ORDER BY priority,updated_at_ms DESC,id LIMIT @pageSize OFFSET @offset
  )
  SELECT c.*,coalesce(e.spins,0) AS spins,coalesce(e.redeemed,0) AS redeemed,coalesce(t.failed,0) AS failed,
    c.name IN (SELECT name FROM campaigns GROUP BY name HAVING count(*)>1) AS duplicate_name
  FROM visible c
  LEFT JOIN (SELECT campaign_id,count(*) spins,sum(status='REDEEMED') redeemed
    FROM entitlements WHERE campaign_id IN (SELECT id FROM visible) GROUP BY campaign_id) e ON e.campaign_id=c.id
  LEFT JOIN (SELECT d.campaign_id,count(DISTINCT d.lead_id) failed FROM telegram_deliveries d
    JOIN leads l ON l.id=d.lead_id AND l.erased_at_ms IS NULL WHERE d.status='FAILED'
    AND d.campaign_id IN (SELECT id FROM visible) GROUP BY d.campaign_id) t ON t.campaign_id=c.id
  ORDER BY c.priority,c.updated_at_ms DESC,c.id`
    )
    .all({ status, q, pageSize, offset: (page - 1) * pageSize }) as (DbCampaignRow & {
    spins: number
    duplicate_name: number
    redeemed: number
    failed: number
    pending: number
    backdrop: string | null
    mechanic: import('../../shared/domain/mechanic').Mechanic | null
    rimStyle: WheelRimStyle | null
    comparison: number | null
    respin: number | null
  })[]
  const sectors = sqlite
    .prepare(
      `SELECT campaign_id,id,short_label AS shortLabel,color_hex AS colorHex,
        CASE WHEN json_valid(prize_payload_json) THEN json_extract(prize_payload_json,'$.featured') END AS featured,
        status,weight,stock_cap AS stockCap,issued_count AS issuedCount,low_stock_threshold AS lowStockThreshold
        FROM campaign_sectors WHERE status='ACTIVE' AND campaign_id IN (SELECT value FROM json_each(?)) ORDER BY display_order`
    )
    .all(JSON.stringify(rows.map((r) => r.id))) as {
    campaign_id: string
    id: string
    shortLabel: string
    colorHex: string
    featured: number | null
    status: 'ACTIVE'
    weight: number
    stockCap: number | null
    issuedCount: number
    lowStockThreshold: number
  }[]
  const byCampaign = Map.groupBy(sectors, (s) => s.campaign_id)
  const today = mskDateStartMs(formatMskDateYmd(nowMs))
  const campaigns = rows.map((row): CampaignRow => ({
    id: row.id,
    editRevision: row.edit_revision,
    status: row.status,
    issuanceWindow: issuanceWindow(row, nowMs),
    publishedRevision: row.published_at_ms === null ? null : row.offer_revision,
    isArchived: !!row.is_archived,
    hasPendingDraft: !!row.pending,
    hasDuplicateName: !!row.duplicate_name,
    updatedAtLabel: formatMskDateTimeRu(row.updated_at_ms),
    updatedAtMs: row.updated_at_ms,
    startsAtLabel: row.starts_at_ms ? formatMskDateRu(row.starts_at_ms) : 'Не задан',
    endsAtLabel: campaignEndLabel(row),
    endsInDays: daysLeft(campaignEndMs(row), today),
    expiresDisplay: formatValidityDisplay(row),
    spinsCount: row.spins,
    redeemedCount: row.redeemed,
    failedTelegramCount: row.failed,
    live: {
      name: row.name,
      slug: row.slug,
      presetId: normalizePresetId(row.theme_preset),
      background: row.backdrop,
      mechanic: appearanceConfigSchema.shape.mechanic.parse(row.mechanic ?? undefined),
      rimStyle: row.rimStyle ?? undefined,
      compareLayouts: row.comparison === 1,
      allowRespin: row.respin === 1,
      sectors: (byCampaign.get(row.id) ?? []).map(({ featured, campaign_id: _, ...sector }) => ({
        ...sector,
        featured: featured === 1,
      })),
    },
  }))
  return { campaigns, counts, page, totalPages, total }
}
