import type { SqliteClient } from '../db/client'
import type { LayoutVariant } from './layout-comparison'
import { parseCampaignConfigs, type DbCampaignRow } from './campaign-mapper'
import { sha256Hex } from './crypto'
import { isSqliteBusy } from './errors'
const fields = {
  open: 'started_ms',
  focus: 'focused_ms',
  input: 'input_ms',
  error: 'error_ms',
  spin: 'spin_ms',
  respin: 'respin_ms',
  landed: 'landed_ms',
  shown: 'shown_ms',
  copy: 'copied_ms',
  download: 'downloaded_ms',
  click: 'clicked_ms',
} as const
export const journeyHash = (campaign: DbCampaignRow, key: string) =>
  sha256Hex([campaign.id, campaign.offer_revision, key].join(':'))

export function markJourney(
  db: SqliteClient,
  c: DbCampaignRow,
  key: string,
  now: number,
  event: keyof typeof fields,
  leadId?: string,
  options?: {
    untracked?: boolean
    errorKind?: string
    variant?: LayoutVariant
    compact?: boolean
    recoveryHash?: string
  }
) {
  const id = journeyHash(c, key)
  if (event === 'open' || event === 'spin' || event === 'respin') {
    const { appearance } = parseCampaignConfigs(c, options?.variant)
    const mode = appearance.pageLayout
    // Only the first open sets the cohort. Wide screens show the form in either mode.
    const revision =
      event === 'open' && appearance.compareLayouts && options?.variant && options.compact
        ? c.offer_revision
        : null
    db.prepare(
      'INSERT OR IGNORE INTO journeys(id,campaign_id,mode,started_ms,untracked,comparison_revision) VALUES(?,?,?,?,?,?)'
    ).run(id, c.id, mode, now, options?.untracked ? 1 : 0, revision)
  }
  if (event === 'open') return
  const field = fields[event]
  const certificateEvent = ['shown', 'click', 'copy', 'download'].includes(event)
  // A recovered certificate belongs to its original visit even after the tab expires
  // or a new campaign revision is published. The cookie never leaves this request.
  if (certificateEvent && options?.recoveryHash) {
    db.prepare(
      `UPDATE journeys SET ${field}=coalesce(${field},?) WHERE campaign_id=? AND issued_ms IS NOT NULL
      AND lead_id=(SELECT lead_id FROM entitlements WHERE campaign_id=? AND recovery_token_hash=?
        AND recovery_expires_at_ms>? AND status!='VOIDED')`
    ).run(now, c.id, c.id, options.recoveryHash, now)
    return
  }
  const condition = certificateEvent
    ? 'AND issued_ms IS NOT NULL'
    : event === 'landed'
      ? 'AND spin_ms IS NOT NULL'
      : ''
  db.prepare(`UPDATE journeys SET ${field}=coalesce(${field},?) WHERE id=? ${condition}`).run(
    now,
    id
  )
  if (event === 'error' && options?.errorKind)
    db.prepare('UPDATE journeys SET error_kind=coalesce(error_kind,?) WHERE id=?').run(
      options.errorKind,
      id
    )
  if (leadId)
    db.prepare('UPDATE journeys SET issued_ms=?,lead_id=? WHERE id=? AND lead_id IS NULL').run(
      now,
      leadId,
      id
    )
}

/**
 * Funnel bookkeeping for a refused attempt. It never replaces the guest's answer: if the database
 * is busy the note is skipped rather than turning a calm refusal into a 500.
 */
export function recordRejection(
  db: SqliteClient,
  slug: string,
  key: string | undefined,
  code: string
) {
  if (!key || code === 'SERVICE_BUSY') return
  try {
    writeRejection(db, slug, key, code)
  } catch (err) {
    if (!isSqliteBusy(err)) throw err
  }
}

function writeRejection(db: SqliteClient, slug: string, key: string, code: string) {
  const c = db.prepare('SELECT id,offer_revision FROM campaigns WHERE slug=?').get(slug) as
    DbCampaignRow | undefined
  if (!c) return
  const category =
    code === 'ALREADY_PARTICIPATED'
      ? 'cooldown'
      : [
            'HOLD_EXPIRED',
            'OFFER_CHANGED',
            'BUSY',
            'CAMPAIGN_EXHAUSTED',
            'CAMPAIGN_PAUSED',
            'CAMPAIGN_ENDED',
            'CAMPAIGN_NOT_STARTED',
          ].includes(code)
        ? 'availability'
        : code === 'VALIDATION_ERROR' || code === 'PHONE_REQUIRED'
          ? 'validation'
          : 'other'
  db.prepare(
    'UPDATE journeys SET rejection=coalesce(rejection,?) WHERE id=? AND issued_ms IS NULL'
  ).run(category, journeyHash(c, key))
}
