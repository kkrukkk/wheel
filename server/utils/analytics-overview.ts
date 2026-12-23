import { ANALYTICS_SOURCES } from '../../shared/constants/placements'
import type { SqliteClient } from '../db/client'
import type { AnalyticsResponse, LayoutComparison } from '../../shared/domain/analytics'
import { readCohorts } from './cohorts'
import { CONFIRMED_VISIT } from './leads-query'
import { DAY_MS, MSK_OFFSET_MS, formatMskDateYmd, mskDateStartMs } from '../../shared/domain/msk'
import { PRIZE_HOLD_MS } from '../../shared/constants/domain'

/** Cohorts use entry time. Inventory and source breakdowns use issuance time. */
export function readAnalyticsOverview(
  sqlite: SqliteClient,
  { campaignId, fromMs, toMs, nowMs }: Parameters<typeof readCohorts>[1]
): AnalyticsResponse {
  const { cohorts, untrackedEntries, kpis } = readCohorts(sqlite, {
    campaignId,
    fromMs,
    toMs,
    nowMs,
  })
  // Restrict the experiment to one offer and one revision per pair of variants.
  const comparisons = campaignId
    ? (sqlite
        .prepare(
          `
    SELECT j.comparison_revision revision, j.mode, count(*) entries, count(j.issued_ms) issued,
           count(*) FILTER (WHERE e.status='REDEEMED') redeemed
      FROM journeys j LEFT JOIN entitlements e ON e.lead_id=j.lead_id
     WHERE j.campaign_id=? AND j.comparison_revision IS NOT NULL AND j.untracked=0
       AND j.started_ms BETWEEN ? AND ?
     GROUP BY j.comparison_revision,j.mode ORDER BY j.comparison_revision DESC,j.mode
  `
        )
        .all(campaignId, fromMs ?? 0, Math.min(toMs ?? nowMs, nowMs)) as LayoutComparison[])
    : []
  // Entitlements & leads in period
  const entWhere = ['1 = 1']
  const entParams: unknown[] = []
  if (campaignId) {
    entWhere.push('e.campaign_id = ?')
    entParams.push(campaignId)
  }
  if (fromMs !== null) {
    entWhere.push('e.created_at_ms >= ?')
    entParams.push(fromMs)
  }
  if (toMs !== null) {
    entWhere.push('e.created_at_ms <= ?')
    entParams.push(toMs)
  }
  const entWhereSql = entWhere.join(' AND ')

  const byCampaign = sqlite
    .prepare(
      `SELECT e.campaign_id AS campaignId,
         COUNT(*) AS issued,
         COUNT(*) FILTER (WHERE ${CONFIRMED_VISIT}) AS visits,
         COUNT(*) FILTER (WHERE e.status = 'REDEEMED') AS redeemed,
         COUNT(*) FILTER (WHERE e.status = 'VOIDED') AS voided,
         COUNT(*) FILTER (WHERE e.status = 'ISSUED' AND e.expires_at_ms < ?) AS expired
       FROM entitlements e JOIN leads l ON l.id = e.lead_id
       WHERE ${entWhereSql} GROUP BY e.campaign_id`
    )
    .all(nowMs, ...entParams) as Array<
    AnalyticsResponse['campaignResults'][number] & { expired: number; voided: number }
  >

  let issuedCount = 0
  let redeemedCount = 0
  const outcomes = { active: 0, expired: 0, voided: 0 }
  for (const row of byCampaign) {
    issuedCount += row.issued
    redeemedCount += row.redeemed
    outcomes.active += row.issued - row.redeemed - row.voided - row.expired
    outcomes.expired += row.expired
    outcomes.voided += row.voided
  }
  const grouped = sqlite
    .prepare(
      `WITH dimension AS (
    SELECT lower(trim(json_extract(l.attribution_json,'$.utmSource'))) raw_source,
           json_extract(l.attribution_json,'$.deviceType') raw_device, e.status,
           ${CONFIRMED_VISIT} visited
      FROM entitlements e JOIN leads l ON e.lead_id=l.id WHERE ${entWhereSql}
    )
    SELECT CASE WHEN coalesce(raw_source, '')='' THEN 'Не указан'
                WHEN raw_source IN (SELECT value FROM json_each(?)) THEN raw_source
                ELSE 'Другие' END source,
           CASE WHEN raw_device IN ('mobile','tablet','desktop') THEN raw_device ELSE 'unknown' END device,
           count(*) n, sum(visited) visits, sum(status='REDEEMED') redeemed
      FROM dimension GROUP BY source,device`
    )
    .all(...entParams, JSON.stringify(ANALYTICS_SOURCES)) as {
    source: string
    device: string | null
    n: number
    visits: number
    redeemed: number
  }[]
  const utmMap = new Map<string, { spins: number; visits: number; redeemed: number }>()
  const deviceMap = new Map<string, number>()
  for (const row of grouped) {
    const totals = utmMap.get(row.source) ?? { spins: 0, visits: 0, redeemed: 0 }
    totals.spins += row.n
    totals.visits += row.visits
    totals.redeemed += row.redeemed
    utmMap.set(row.source, totals)
    const device = row.device || 'unknown'
    deviceMap.set(device, (deviceMap.get(device) ?? 0) + row.n)
  }
  const totalLeadsInPeriod = Math.max(1, issuedCount)
  const utmBreakdown = Array.from(utmMap.entries())
    .map(([source, val]) => ({
      source,
      spins: val.spins,
      visits: val.visits,
      redeemed: val.redeemed,
      sharePct: Math.round((val.spins / totalLeadsInPeriod) * 100),
      redeemPct: val.spins > 0 ? Math.round((val.redeemed / val.spins) * 100) : 0,
    }))
    .sort((a, b) => b.spins - a.spins || a.source.localeCompare(b.source, 'ru'))

  const deviceLabels: Record<AnalyticsResponse['deviceSplit'][number]['key'], string> = {
    mobile: 'Мобильные устройства',
    tablet: 'Планшеты',
    desktop: 'Десктоп',
    unknown: 'Не указано',
  }
  const deviceSplit = (['mobile', 'tablet', 'desktop', 'unknown'] as const).map((key) => {
    const count = deviceMap.get(key) ?? 0
    return {
      key,
      label: deviceLabels[key],
      count,
      pct: issuedCount > 0 ? Math.round((count / issuedCount) * 100) : 0,
    }
  })

  // Per-prize distribution
  const sectorScopeId = campaignId
  let prizeDistribution: Array<{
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
  }> = []
  let prizeScopeCampaignName = ''

  if (sectorScopeId) {
    const scopeCmp = sqlite
      .prepare('SELECT name FROM campaigns WHERE id = ?')
      .get(sectorScopeId) as { name: string } | undefined
    prizeScopeCampaignName = scopeCmp?.name || ''

    const secRows = sqlite
      .prepare(
        `SELECT s.id, s.short_label, s.full_title, s.color_hex, s.stock_cap, s.issued_count, s.low_stock_threshold
         FROM campaign_sectors s
         WHERE s.campaign_id = ?
         ORDER BY s.display_order ASC`
      )
      .all(sectorScopeId) as Array<{
      id: string
      short_label: string
      full_title: string
      color_hex: string
      stock_cap: number | null
      issued_count: number
      low_stock_threshold: number
    }>

    const secCounts = sqlite
      .prepare(
        `SELECT e.sector_id, COUNT(*) AS issued_cnt,
                SUM(CASE WHEN e.status = 'REDEEMED' THEN 1 ELSE 0 END) AS redeemed_cnt
         FROM entitlements e
         WHERE ${entWhereSql}
         GROUP BY e.sector_id`
      )
      .all(...entParams) as Array<{
      sector_id: string
      issued_cnt: number
      redeemed_cnt: number | null
    }>

    const countBySec = new Map(secCounts.map((r) => [r.sector_id, r]))
    const totalScopeIssued = Math.max(
      1,
      secCounts.reduce((s, r) => s + r.issued_cnt, 0)
    )

    prizeDistribution = secRows.map((sec) => {
      const c = countBySec.get(sec.id)
      const issuedInPeriod = c?.issued_cnt ?? 0
      const redeemed = c?.redeemed_cnt ?? 0
      return {
        id: sec.id,
        colorHex: sec.color_hex,
        label: sec.short_label,
        fullTitle: sec.full_title,
        issuedInPeriod,
        totalIssued: sec.issued_count,
        stockCap: sec.stock_cap,
        lowStockThreshold: sec.low_stock_threshold,
        redeemed,
        redeemPct: issuedInPeriod > 0 ? Math.round((redeemed / issuedInPeriod) * 100) : 0,
        sharePct:
          issuedInPeriod > 0 ? Math.round((issuedInPeriod / totalScopeIssued) * 1000) / 10 : 0,
      }
    })
  }

  const timeline = readTimeline(sqlite, entWhereSql, entParams, {
    campaignId,
    fromMs,
    toMs: Math.min(toMs ?? nowMs, nowMs),
  })
  return {
    giftChannels: readGiftChannels(sqlite, entWhereSql, entParams, {
      campaignId,
      from: fromMs ?? 0,
      to: Math.min(toMs ?? nowMs, nowMs),
      nowMs,
    }),
    timeline,
    window: { fromMs, toMs, asOfMs: nowMs },
    cohorts,
    untrackedEntries,
    comparisons,
    campaignResults: campaignId
      ? []
      : byCampaign.map(({ campaignId, issued, visits, redeemed }) => ({
          campaignId,
          issued,
          visits,
          redeemed,
        })),
    hasData:
      kpis.views > 0 || untrackedEntries > 0 || issuedCount > 0 || timeline.redeemedTotal > 0,
    outcomes,
    kpis: { ...kpis, issued: issuedCount, redeemed: redeemedCount },
    utmBreakdown,
    deviceSplit,
    prizeScopeCampaignName,
    prizeDistribution,
  }
}

const GIFT_CHANNELS = ['phone', 'max', 'telegram'] as const

function readGiftChannels(
  sqlite: SqliteClient,
  entWhereSql: string,
  entParams: unknown[],
  range: { campaignId: string | null; from: number; to: number; nowMs: number }
): AnalyticsResponse['giftChannels'] {
  // A frozen snapshot without a channel predates bots: the gift was claimed by phone.
  const issued = sqlite
    .prepare(
      `SELECT coalesce(json_extract(e.terms_snapshot_json,'$.giftChannel'),'phone') channel,
              count(*) issued, count(*) FILTER (WHERE e.status='REDEEMED') redeemed
         FROM entitlements e WHERE ${entWhereSql} GROUP BY channel`
    )
    .all(...entParams) as Array<{ channel: string; issued: number; redeemed: number }>
  // Entries anchored like the funnel: a chat link was taken and the entry ended without a gift.
  // A guest whose reservation still runs may yet press Start, so they are not counted yet.
  const abandoned = sqlite
    .prepare(
      `SELECT j.bot_channel channel, count(*) n FROM journeys j
        WHERE j.bot_link_ms < ? AND j.issued_ms IS NULL AND j.untracked=0
          AND j.started_ms BETWEEN ? AND ? ${range.campaignId ? 'AND j.campaign_id=?' : ''}
        GROUP BY j.bot_channel`
    )
    .all(
      range.nowMs - PRIZE_HOLD_MS,
      range.from,
      range.to,
      ...(range.campaignId ? [range.campaignId] : [])
    ) as Array<{
    channel: string
    n: number
  }>
  return GIFT_CHANNELS.map((channel) => {
    const row = issued.find((r) => r.channel === channel)
    return {
      channel,
      issued: row?.issued ?? 0,
      redeemed: row?.redeemed ?? 0,
      abandoned:
        channel === 'phone' ? null : (abandoned.find((r) => r.channel === channel)?.n ?? 0),
    }
  })
}

const MAX_DAYS = 45
const MAX_WEEKS = 52
const mskDay = (column: string) => `date((${column} + ${MSK_OFFSET_MS}) / 1000.0, 'unixepoch')`

function readTimeline(
  sqlite: SqliteClient,
  entWhereSql: string,
  entParams: unknown[],
  range: { campaignId: string | null; fromMs: number | null; toMs: number }
): AnalyticsResponse['timeline'] {
  const scope = range.campaignId ? 'AND e.campaign_id=?' : ''
  const scopeParams = range.campaignId ? [range.campaignId] : []
  const first =
    range.fromMs ??
    (
      sqlite
        .prepare(`SELECT min(e.created_at_ms) first FROM entitlements e WHERE 1=1 ${scope}`)
        .get(...scopeParams) as { first: number | null }
    ).first
  if (first === null || first > range.toMs)
    return { unit: 'day', truncated: false, redeemedTotal: 0, buckets: [] }
  const issued = new Map(
    (
      sqlite
        .prepare(
          `SELECT ${mskDay('e.created_at_ms')} d, count(*) n FROM entitlements e
            WHERE ${entWhereSql} GROUP BY d`
        )
        .all(...entParams) as Array<{ d: string; n: number }>
    ).map((r) => [r.d, r.n])
  )
  // Redemptions are placed on the day of the visit, whenever the certificate was issued.
  const redeemed = new Map(
    (
      sqlite
        .prepare(
          `SELECT ${mskDay('e.redeemed_at_ms')} d, count(*) n FROM entitlements e
            WHERE e.status='REDEEMED' AND e.redeemed_at_ms BETWEEN ? AND ? ${scope} GROUP BY d`
        )
        .all(first, range.toMs, ...scopeParams) as Array<{ d: string; n: number }>
    ).map((r) => [r.d, r.n])
  )
  const start = mskDateStartMs(formatMskDateYmd(first))
  const end = mskDateStartMs(formatMskDateYmd(range.toMs))
  const days = (end - start) / DAY_MS + 1
  const unit = days > MAX_DAYS ? 'week' : 'day'
  const step = unit === 'week' ? 7 : 1
  // Keep only the visible Monday-based weeks. Totals still cover the full query.
  const weekday = (new Date(start + MSK_OFFSET_MS).getUTCDay() + 6) % 7
  const firstBucket = unit === 'week' ? start - weekday * DAY_MS : start
  const count = Math.floor((end - firstBucket) / (step * DAY_MS)) + 1
  const skip = unit === 'week' ? Math.max(0, count - MAX_WEEKS) : 0
  const buckets: AnalyticsResponse['timeline']['buckets'] = []
  for (let index = skip; index < count; index++) {
    const cursor = firstBucket + index * step * DAY_MS
    const bucket = { fromYmd: formatMskDateYmd(cursor), issued: 0, redeemed: 0 }
    for (let d = 0; d < step; d++) {
      const day = formatMskDateYmd(cursor + d * DAY_MS)
      bucket.issued += issued.get(day) ?? 0
      bucket.redeemed += redeemed.get(day) ?? 0
    }
    buckets.push(bucket)
  }
  return {
    unit,
    truncated: skip > 0,
    redeemedTotal: Array.from(redeemed.values()).reduce((sum, count) => sum + count, 0),
    buckets,
  }
}
