import type { SqliteClient } from '../db/client'
import { VISIT_WINDOW_MS, type JourneyCohort } from '../../shared/domain/analytics'

const term = (name: string) => `json_extract(e.terms_snapshot_json,'$.${name}')`
/** Estimate from frozen terms only. The register does not report actual payments. */
const MIN_BILL = term('minCheckRub')
const DISCOUNT = `coalesce(${term('amountRub')},
  min(${MIN_BILL} * ${term('percent')} / 100.0, coalesce(${term('maxDiscountRub')}, ${MIN_BILL})),
  0)`

/** One row per entry. The denominator is anchored to entry time, including sessions without a win. */
export function readCohorts(
  db: SqliteClient,
  range: {
    campaignId: string | null
    fromMs: number | null
    toMs: number | null
    nowMs: number
  }
) {
  const params: Record<string, string | number> = {
    from: range.fromMs ?? 0,
    to: Math.min(range.toMs ?? range.nowMs, range.nowMs),
    mature: range.nowMs - VISIT_WINDOW_MS,
    window: VISIT_WINDOW_MS,
  }
  if (range.campaignId) params.campaign = range.campaignId
  const rows = db
    .prepare(
      `
    SELECT j.mode, j.untracked, count(*) entries,
           count(j.focused_ms) focused, count(j.input_ms) inputs, count(j.error_ms) errors,
           count(j.landed_ms) landed,
           count(*) FILTER (WHERE j.landed_ms IS NOT NULL AND j.issued_ms IS NULL) unclaimed,
           count(j.copied_ms) copied, count(j.downloaded_ms) downloaded,
           count(j.rejection) rejected, count(j.spin_ms) spins, count(j.respin_ms) respins,
           count(j.issued_ms) issued, count(j.shown_ms) shown, count(j.clicked_ms) clicks,
           count(j.contacted_ms) contacted, count(j.booked_ms) bookings,
           -- A redeemed certificate is a visit the reception desk has seen, stage or not.
           count(COALESCE(j.visited_ms, e.redeemed_at_ms)) visits,
           count(*) FILTER (WHERE j.started_ms <= @mature) mature,
           count(*) FILTER (WHERE j.started_ms <= @mature
             AND (j.visited_ms BETWEEN j.started_ms AND j.started_ms + @window
               OR e.redeemed_at_ms BETWEEN j.started_ms AND j.started_ms + @window)) visits30,
           count(*) FILTER (WHERE e.status = 'REDEEMED') redeemed,
           count(*) FILTER (WHERE e.status = 'REDEEMED' AND ${MIN_BILL} > 0) billed,
           coalesce(sum(max(0, ${MIN_BILL} - ${DISCOUNT}))
             FILTER (WHERE e.status = 'REDEEMED' AND ${MIN_BILL} > 0), 0) billsRub,
           count(*) FILTER (WHERE COALESCE(j.visited_ms, e.redeemed_at_ms) IS NULL
             AND l.follow_up_status != 'LOST' AND e.status != 'VOIDED') unresolved,
           count(*) FILTER (WHERE l.marketing_consent=0
             AND json_extract(l.consent_snapshot_json,'$.marketingWithdrawnAtMs') IS NOT NULL) withdrawn
      FROM journeys j
      LEFT JOIN leads l ON l.id=j.lead_id
      LEFT JOIN entitlements e ON e.lead_id=j.lead_id
     WHERE j.started_ms BETWEEN @from AND @to ${range.campaignId ? 'AND j.campaign_id=@campaign' : ''}
     GROUP BY j.mode, j.untracked ORDER BY j.mode
  `
    )
    .all(params) as Array<JourneyCohort & { untracked: number }>
  const cohorts = rows.filter((r) => !r.untracked)
  const untrackedEntries = rows.reduce((n, r) => n + (r.untracked ? r.entries : 0), 0)
  const sum = (field: Exclude<keyof JourneyCohort, 'mode'>) =>
    cohorts.reduce((n, r) => n + r[field], 0)
  return {
    cohorts,
    untrackedEntries,
    kpis: {
      views: sum('entries'),
      inputs: sum('inputs'),
      wheelSpins: sum('spins'),
      unclaimed: sum('unclaimed'),
      sqnsClicks: sum('clicks'),
      cohortIssued: sum('issued'),
      cohortRedeemed: sum('redeemed'),
      bookings: sum('bookings'),
      visits: sum('visits'),
      billed: sum('billed'),
      billsRub: Math.floor(sum('billsRub')),
    },
  }
}
