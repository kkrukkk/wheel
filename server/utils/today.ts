import {
  DAY_MS,
  formatMskDateYmd,
  mskDateEndInclusiveMs,
  mskDateStartMs,
} from '../../shared/domain/msk'
import type { CallReason, TodayCall, TodayReport } from '../../shared/domain/today'
import type { SqliteClient } from '../db/client'
import { listAdminCampaigns } from './campaign-list'

const SOON_DAYS = 3
const QUEUE_LIMIT = 10

/** The guests to call and the numbers of the day, for the first screen of the workspace. */
export function readToday(sqlite: SqliteClient, nowMs = Date.now()): TodayReport {
  const today = mskDateStartMs(formatMskDateYmd(nowMs))
  const yesterday = today - DAY_MS
  const perDay = (table: 'journeys' | 'entitlements', column: string) =>
    sqlite
      .prepare(
        `SELECT count(*) FILTER (WHERE ${column} >= @today) today,
                count(*) FILTER (WHERE ${column} < @today) yesterday
           FROM ${table} WHERE ${column} >= @yesterday AND ${column} <= @nowMs`
      )
      .get({ today, yesterday, nowMs }) as TodayReport['issued']

  // A call soon after the draw reaches the guest while she remembers it, so new gifts go first.
  // Then come those about to expire. «Не дозвонились» as the latest mark sends a guest to the end.
  const queue = sqlite
    .prepare(
      `WITH open AS (
         SELECT l.opaque_id opaqueId, coalesce(l.display_name,'') name, l.canonical_phone phone,
           coalesce(json_extract(e.terms_snapshot_json,'$.shortLabel'),'Подарок') gift,
           c.name campaign, e.created_at_ms issuedAtMs, e.expires_at_ms expiresAtMs,
           CASE
             WHEN substr(l.follow_up_note, 1, instr(l.follow_up_note || char(10), char(10)))
               LIKE '%Не дозвонились%' THEN 'missed'
             WHEN l.follow_up_status = 'NEW' AND e.created_at_ms >= @fresh THEN 'fresh'
             WHEN e.expires_at_ms <= @soon THEN 'expiring'
             WHEN l.follow_up_status = 'NEW' THEN 'waiting'
           END reason
         FROM leads l
         JOIN entitlements e ON e.lead_id = l.id
         JOIN campaigns c ON c.id = l.campaign_id
         WHERE l.erased_at_ms IS NULL AND l.canonical_phone IS NOT NULL
           AND l.follow_up_status IN ('NEW','CONTACTED')
           AND e.status = 'ISSUED' AND e.expires_at_ms >= @nowMs
           -- A guest of an evening has nothing to book: she comes on its day.
           AND json_extract(e.terms_snapshot_json,'$.event') IS NULL
       )
       SELECT *, count(*) OVER () total FROM open WHERE reason IS NOT NULL
       ORDER BY CASE reason WHEN 'fresh' THEN 0 WHEN 'expiring' THEN 1 WHEN 'waiting' THEN 2 ELSE 3 END,
         CASE reason WHEN 'expiring' THEN expiresAtMs ELSE -issuedAtMs END, opaqueId
       LIMIT @limit`
    )
    .all({
      nowMs,
      fresh: nowMs - DAY_MS,
      soon: mskDateEndInclusiveMs(formatMskDateYmd(nowMs + (SOON_DAYS - 1) * DAY_MS)),
      limit: QUEUE_LIMIT,
    }) as (TodayCall & { reason: CallReason; total: number })[]

  const issuedToday = new Map(
    sqlite
      .prepare(
        'SELECT campaign_id, count(*) FROM entitlements WHERE created_at_ms >= ? GROUP BY campaign_id'
      )
      .raw()
      .all(today) as [string, number][]
  )
  return {
    nowMs,
    entries: perDay('journeys', 'started_ms'),
    issued: perDay('entitlements', 'created_at_ms'),
    redeemed: perDay('entitlements', 'redeemed_at_ms'),
    calls: queue.map(({ total: _, ...call }) => call),
    callsTotal: queue[0]?.total ?? 0,
    campaigns: listAdminCampaigns(sqlite, {}, nowMs)
      .campaigns.filter((row) => row.status === 'ACTIVE' || row.status === 'PAUSED')
      .map((row) => ({ ...row, issuedToday: issuedToday.get(row.id) ?? 0 })),
  }
}
