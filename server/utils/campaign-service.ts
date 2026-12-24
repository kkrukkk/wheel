import { botChannels } from '../../shared/domain/gift-delivery'
import { giftBot } from './gift-bot-config'
import { randomUUID } from 'node:crypto'
import type { SqliteClient } from '../db/client'
import {
  DRAFT_SAVE_BLOCKERS,
  type PublishReadinessResult,
  validateCampaignConfig,
} from '../../shared/domain/campaign-validation'
import {
  formatMskDateRu,
  formatMskDateTimeRu,
  mskDateEndInclusiveMs,
  mskDateStartMs,
  parseRuOrIsoDateToYmd,
} from '../../shared/domain/msk'
import { inviteEvent } from '../../shared/domain/invite'
import {
  appearanceConfigSchema,
  campaignEditorPayloadSchema,
  sectorBenefit,
  type CampaignEditorPayload,
  type AdminCampaignDetailDTO,
  type SectorEditorInput,
} from '../../shared/schemas/campaign'
import { writeAuditLog } from './audit'
import {
  campaignRowToEditorPayload,
  campaignEndLabel,
  formatValidityDisplay,
  getClinicSettingsRow,
  safeJsonParse,
  type DbCampaignRow,
  type DbSectorRow,
} from './campaign-mapper'

export function loadAdminCampaignDetail(
  sqlite: SqliteClient,
  campaignId: string
): AdminCampaignDetailDTO | null {
  const row = sqlite.prepare('SELECT * FROM campaigns WHERE id = ?').get(campaignId) as
    DbCampaignRow | undefined
  if (!row) return null

  const sectorRows = sqlite
    .prepare('SELECT * FROM campaign_sectors WHERE campaign_id = ? ORDER BY display_order ASC')
    .all(campaignId) as DbSectorRow[]

  const stats = sqlite
    .prepare(
      `SELECT
         COUNT(*) AS spins_count,
         SUM(CASE WHEN status = 'REDEEMED' THEN 1 ELSE 0 END) AS redeemed_count
       FROM entitlements
       WHERE campaign_id = ?`
    )
    .get(campaignId) as { spins_count: number; redeemed_count: number | null }

  const tgFailed = sqlite
    .prepare(
      `SELECT COUNT(DISTINCT d.lead_id) AS cnt FROM telegram_deliveries d
       JOIN leads l ON l.id=d.lead_id AND l.erased_at_ms IS NULL
       WHERE d.campaign_id = ? AND d.status = 'FAILED'`
    )
    .get(campaignId) as { cnt: number }

  const live = campaignRowToEditorPayload(row, sectorRows)
  let editor = live
  let hasPendingDraft = false

  if (row.pending_draft_json) {
    const parsed = campaignEditorPayloadSchema.safeParse(
      safeJsonParse(row.pending_draft_json, null)
    )
    if (parsed.success) {
      editor = reconcileIssuedSectors(parsed.data, live)
      hasPendingDraft = true
    }
  }

  return {
    availableBots: botChannels.filter((channel) => giftBot(channel)),
    dataRetentionDays: getClinicSettingsRow(sqlite).data_retention_days,
    id: row.id,
    status: row.status,
    isArchived: Boolean(row.is_archived),
    publishedAtMs: row.published_at_ms,
    publishedRevision: row.published_at_ms === null ? null : row.offer_revision,
    updatedAtMs: row.updated_at_ms,
    updatedAtLabel: formatMskDateTimeRu(row.updated_at_ms),
    startsAtLabel: row.starts_at_ms ? formatMskDateRu(row.starts_at_ms) : 'Не задан',
    endsAtLabel: campaignEndLabel(row),
    expiresDisplay: formatValidityDisplay(row),
    spinsCount: stats.spins_count || 0,
    redeemedCount: stats.redeemed_count || 0,
    failedTelegramCount: tgFailed.cnt || 0,
    hasPendingDraft,
    editor: { ...editor, editRevision: row.edit_revision },
    live: { ...live, editRevision: row.edit_revision },
  }
}

/** A prize removed in a draft can still be issued from the published version. Keep its ledger. */
function reconcileIssuedSectors(next: CampaignEditorPayload, live: CampaignEditorPayload) {
  const issued = new Map(live.sectors.map((s) => [s.id, s.issuedCount]))
  const sectors = next.sectors.map((s) => ({ ...s, issuedCount: issued.get(s.id) ?? 0 }))
  const seen = new Set(sectors.map((s) => s.id))
  for (const s of live.sectors) {
    if (s.issuedCount && !seen.has(s.id)) sectors.push({ ...s, status: 'ARCHIVED' })
  }
  return { ...next, sectors }
}

/** Old configuration can only enter the ordinary draft flow, including the revision guard. */
export function readPublishedConfiguration(
  sqlite: SqliteClient,
  campaignId: string,
  revision: number
) {
  const text = sqlite
    .prepare('SELECT payload_json FROM campaign_versions WHERE campaign_id=? AND revision=?')
    .pluck()
    .get(campaignId, revision) as string | undefined
  if (!text) return null
  const parsed = campaignEditorPayloadSchema.safeParse(safeJsonParse(text, null))
  const current = loadAdminCampaignDetail(sqlite, campaignId)
  if (!current || !parsed.success) return null
  const next = parsed.data
  next.editRevision = current.live.editRevision
  next.slug = current.live.slug
  return reconcileIssuedSectors(next, current.live)
}

/** What a ticket of one edition invites to: the live campaign, or the version it replaced. */
export function publishedEvent(sqlite: SqliteClient, campaign: DbCampaignRow, revision: number) {
  const saved =
    revision === campaign.offer_revision
      ? campaign.appearance_config_json
      : (sqlite
          .prepare(
            `SELECT json_extract(payload_json,'$.appearance') FROM campaign_versions
             WHERE campaign_id=? AND revision=?`
          )
          .pluck()
          .get(campaign.id, revision) as string | undefined)
  const { success, data } = appearanceConfigSchema.safeParse(safeJsonParse(saved, null))
  const event = success && inviteEvent(data)
  return event ? { event, revision, title: data.headline } : null
}

function saveSnapshot(
  sqlite: SqliteClient,
  campaignId: string,
  revision: number,
  publishedAt: number
) {
  const row = sqlite.prepare('SELECT * FROM campaigns WHERE id=?').get(campaignId) as DbCampaignRow
  const rows = sqlite
    .prepare('SELECT * FROM campaign_sectors WHERE campaign_id=? ORDER BY display_order')
    .all(campaignId) as DbSectorRow[]
  const snapshot = campaignRowToEditorPayload(row, rows)
  // Counter values are read only from the current inventory on restore.
  for (const sector of snapshot.sectors) sector.issuedCount = 0
  sqlite
    .prepare(
      'INSERT INTO campaign_versions (campaign_id,revision,published_ms,payload_json) VALUES (?,?,?,?)'
    )
    .run(campaignId, revision, publishedAt, JSON.stringify(snapshot))
}

export function buildSectorDbValues(sec: SectorEditorInput) {
  const prizePayload = {
    featured: !!sec.featured,
    benefitKind:
      sec.benefitKind ?? (sec.prizeType === 'FREE_SERVICE_OR_GIFT' ? 'GIFT' : 'DISCOUNT'),
    valuationRub: sec.prizeType === 'FREE_SERVICE_OR_GIFT' ? sec.valuationRub : null,
    ...sectorBenefit(sec),
    maxDiscountRub: sec.maxDiscountRub || null,
    shortSublabel: sec.shortSublabel || '',
    serviceLine: sec.serviceLine,
  }
  const offerRules = {
    eligibleServicesText: sec.eligibleServices || 'Процедуры клиники Re’Me',
    minCheckRub: sec.minCheckRub ?? null,
    stackableWithOtherPromos: false,
    stackableWithLoyaltyBonuses: false,
    quizAnswers: sec.quizAnswers,
  }
  const resultOverride =
    sec.resultHeadlineOverride ||
    sec.resultDescriptionOverride ||
    sec.bookingLabel ||
    sec.sqnsUrlOverride ||
    sec.resultImagePath
      ? JSON.stringify({
          headline: sec.resultHeadlineOverride || undefined,
          description: sec.resultDescriptionOverride || undefined,
          bookingLabel: sec.bookingLabel || undefined,
          sqnsUrl: sec.sqnsUrlOverride || undefined,
          imagePath: sec.resultImagePath ?? null,
        })
      : null

  return {
    prizePayloadJson: JSON.stringify(prizePayload),
    offerRulesJson: JSON.stringify(offerRules),
    resultOverrideJson: resultOverride,
    codePrefix:
      sec.codeMode === 'STATIC' && sec.codePrefix.trim().toUpperCase().startsWith('TEST')
        ? 'REME-'
        : (sec.codePrefix || 'REME-').trim().toUpperCase(),
    staticCode:
      sec.codeMode === 'STATIC' ? (sec.staticCode || '').trim().toUpperCase() || null : null,
  }
}

export function getExistingSlugs(sqlite: SqliteClient, excludeId?: string): Set<string> {
  const rows = (
    excludeId
      ? sqlite.prepare('SELECT slug FROM campaigns WHERE id != ?').all(excludeId)
      : sqlite.prepare('SELECT slug FROM campaigns').all()
  ) as Array<{ slug: string }>
  return new Set(rows.map((r) => r.slug.toLowerCase()))
}

export function validateCampaignAgainstDb(
  sqlite: SqliteClient,
  campaignId: string,
  payload: CampaignEditorPayload
): PublishReadinessResult {
  const existingSlugs = getExistingSlugs(sqlite, campaignId)
  const campaign = sqlite
    .prepare('SELECT slug,status FROM campaigns WHERE id=?')
    .get(campaignId) as Pick<DbCampaignRow, 'slug' | 'status'>
  const existingSectors = sqlite
    .prepare('SELECT id, issued_count FROM campaign_sectors WHERE campaign_id = ?')
    .all(campaignId) as Array<{ id: string; issued_count: number }>
  const existingMap = new Map(existingSectors.map((s) => [s.id, { issuedCount: s.issued_count }]))

  const validation = validateCampaignConfig(payload, {
    availableBots: botChannels.filter((channel) => giftBot(channel)),
    dataRetentionDays: getClinicSettingsRow(sqlite).data_retention_days,
    existingSlugs,
    currentSlug: campaign.slug,
    published: campaign.status !== 'DRAFT',
    existingSectorsById: existingMap,
  })
  const uniqueCode = sqlite.prepare(
    "SELECT 1 FROM entitlements WHERE code_mode='AUTO_GENERATED' AND UPPER(code)=? LIMIT 1"
  )
  payload.sectors.forEach((sector, sectorIndex) => {
    if (sector.status !== 'ACTIVE' || sector.codeMode !== 'STATIC' || !sector.staticCode) return
    if (!uniqueCode.get(sector.staticCode.trim().toUpperCase())) return
    validation.ready = false
    validation.issues.push({
      code: 'STATIC_CODE_IN_USE',
      tab: 'sectors',
      severity: 'blocker',
      field: 'sectors.staticCode',
      sectorIndex,
      message: 'Такой промокод уже выдан как индивидуальный. Выберите другой общий код.',
    })
  })
  return validation
}

/**
 * Applies a validated CampaignEditorPayload directly to live `campaigns` + `campaign_sectors`
 * inside a synchronous BEGIN IMMEDIATE transaction, resetting alert flags when stock is replenished (INV-3.5).
 */
export function applyCampaignPayloadLive(
  sqlite: SqliteClient,
  params: {
    campaignId: string
    payload: CampaignEditorPayload
    actorUserId: string
    actorRole: string
    auditAction: string
    nextStatus?: DbCampaignRow['status']
  }
): { ok: true } | { ok: false; validation: PublishReadinessResult } {
  const { campaignId, payload, actorUserId, actorRole, auditAction, nextStatus } = params

  const nowMs = Date.now()
  const startYmd = parseRuOrIsoDateToYmd(payload.startsAtDate)
  const endYmd = parseRuOrIsoDateToYmd(payload.endsAtDate)
  const startsAtMs = startYmd ? mskDateStartMs(startYmd) : null
  const endsAtMs = endYmd ? mskDateEndInclusiveMs(endYmd) : null

  const tx = sqlite.transaction(
    (): { ok: true } | { ok: false; validation: PublishReadinessResult } => {
      const validation = validateCampaignAgainstDb(sqlite, campaignId, payload)
      // A draft may be incomplete, but its values must survive a save and reload.
      const isPublishingOrLive = nextStatus === 'ACTIVE' || auditAction === 'CAMPAIGN_UPDATE_LIVE'
      if (isPublishingOrLive && !validation.ready) {
        return { ok: false, validation }
      }
      const hardDraftBlockers = validation.issues.filter((i) => DRAFT_SAVE_BLOCKERS.has(i.code))
      if (!isPublishingOrLive && hardDraftBlockers.length > 0) {
        return {
          ok: false,
          validation: { ready: false, issues: hardDraftBlockers, warnings: validation.warnings },
        }
      }

      const existingCampaign = sqlite
        .prepare('SELECT * FROM campaigns WHERE id = ?')
        .get(campaignId) as DbCampaignRow

      const existingSectors = sqlite
        .prepare('SELECT * FROM campaign_sectors WHERE campaign_id = ?')
        .all(campaignId) as DbSectorRow[]
      const existingById = new Map(existingSectors.map((s) => [s.id, s]))

      const resolvedStatus = nextStatus ?? existingCampaign.status
      const nextRevision =
        isPublishingOrLive && existingCampaign.status !== 'DRAFT'
          ? existingCampaign.offer_revision + 1
          : existingCampaign.offer_revision
      if (
        existingCampaign.status !== 'DRAFT' &&
        isPublishingOrLive &&
        !sqlite
          .prepare('SELECT 1 FROM campaign_versions WHERE campaign_id=? AND revision=?')
          .get(campaignId, existingCampaign.offer_revision)
      )
        saveSnapshot(
          sqlite,
          campaignId,
          existingCampaign.offer_revision,
          existingCampaign.published_at_ms ?? existingCampaign.updated_at_ms
        )
      const publishedAtMs =
        resolvedStatus === 'ACTIVE'
          ? (existingCampaign.published_at_ms ?? nowMs)
          : existingCampaign.published_at_ms

      // Check if any sector now has available stock -> reset campaign exhausted_alerted (INV-3.5)
      let hasAnyEligibleAfter = false

      const keepIds = new Set<string>()
      const upsertUpdate = sqlite.prepare(
        `UPDATE campaign_sectors
       SET display_order = ?, status = ?, short_label = ?, full_title = ?, color_hex = ?, icon_path = ?,
           prize_type = ?, prize_payload_json = ?, offer_rules_json = ?, weight = ?, stock_cap = ?,
           code_mode = ?, code_prefix = ?, static_code = ?, low_stock_threshold = ?,
           low_stock_alerted = ?, depleted_alerted = ?, result_override_json = ?, updated_at_ms = ?
       WHERE id = ? AND campaign_id = ?`
      )
      const insertSector = sqlite.prepare(
        `INSERT INTO campaign_sectors
         (id, campaign_id, display_order, status, short_label, full_title, color_hex, icon_path, prize_type, prize_payload_json, offer_rules_json, weight, stock_cap, issued_count, code_mode, code_prefix, static_code, low_stock_threshold, low_stock_alerted, depleted_alerted, result_override_json, created_at_ms, updated_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, 0, ?, ?, ?)`
      )

      payload.sectors.forEach((sec, idx) => {
        const dbVals = buildSectorDbValues(sec)
        const safeWeight = Math.max(1, Math.min(9999, Math.trunc(sec.weight || 1)))
        const existing = sec.id ? existingById.get(sec.id) : undefined
        // Only the database can change issued_count. The editable fields bind in the
        // same order on insert and update, excluding counters and alert flags.
        const sectorFields = [
          idx,
          sec.status,
          sec.shortLabel,
          sec.fullTitle,
          sec.colorHex,
          sec.iconPath ?? null,
          sec.prizeType,
          dbVals.prizePayloadJson,
          dbVals.offerRulesJson,
          safeWeight,
          sec.stockCap,
          sec.codeMode,
          dbVals.codePrefix,
          dbVals.staticCode,
          sec.lowStockThreshold,
        ]

        if (existing) {
          keepIds.add(existing.id)
          const remaining =
            sec.stockCap === null ? Number.POSITIVE_INFINITY : sec.stockCap - existing.issued_count
          if (sec.status === 'ACTIVE' && remaining > 0) {
            hasAnyEligibleAfter = true
          }
          // INV-3.5: Replenishing stock strictly above threshold resets alert triggers!
          const nextLowAlerted =
            sec.stockCap === null || remaining > sec.lowStockThreshold
              ? 0
              : existing.low_stock_alerted
          const nextDepletedAlerted =
            sec.stockCap === null || remaining > 0 ? 0 : existing.depleted_alerted

          upsertUpdate.run(
            ...sectorFields,
            nextLowAlerted,
            nextDepletedAlerted,
            dbVals.resultOverrideJson,
            nowMs,
            existing.id,
            campaignId
          )
        } else {
          const newId = `sec_${randomUUID().slice(0, 12)}`
          keepIds.add(newId)
          if (sec.status === 'ACTIVE') {
            hasAnyEligibleAfter = true
          }
          insertSector.run(
            newId,
            campaignId,
            ...sectorFields,
            dbVals.resultOverrideJson,
            nowMs,
            nowMs
          )
        }
      })

      // Delete removed sectors with issued_count === 0 (those with issued_count > 0 were already blocked above)
      for (const oldSec of existingSectors) {
        if (!keepIds.has(oldSec.id)) {
          if (oldSec.issued_count === 0) {
            sqlite.prepare('DELETE FROM campaign_sectors WHERE id = ?').run(oldSec.id)
          } else {
            sqlite
              .prepare(
                "UPDATE campaign_sectors SET status = 'ARCHIVED', updated_at_ms = ? WHERE id = ?"
              )
              .run(nowMs, oldSec.id)
          }
        }
      }

      const nextExhaustedAlerted = hasAnyEligibleAfter ? 0 : existingCampaign.exhausted_alerted

      sqlite
        .prepare(
          `UPDATE campaigns
         SET slug = ?, name = ?, status = ?, is_archived = ?, is_guaranteed_prize = ?, starts_at_ms = ?, ends_at_ms = ?,
             show_countdown = ?, exhausted_sector_mode = ?, exhausted_alerted = ?, cooldown_mode = ?, cooldown_days = ?,
             validity_mode = ?, validity_fixed_date = ?, validity_relative_days = ?, redemption_hard_cutoff_date = ?,
             theme_preset = ?, appearance_config_json = ?, form_config_json = ?, legal_config_json = ?, result_config_json = ?,
             edit_revision=edit_revision+1,offer_revision=?,pending_draft_json = NULL, published_at_ms = ?, updated_at_ms = ?
         WHERE id = ?`
        )
        .run(
          payload.slug,
          payload.name,
          resolvedStatus,
          resolvedStatus === 'ACTIVE' ? 0 : existingCampaign.is_archived,
          payload.isGuaranteedPrize ? 1 : 0,
          startsAtMs,
          endsAtMs,
          payload.showCountdown ? 1 : 0,
          payload.exhaustedSectorMode,
          nextExhaustedAlerted,
          payload.cooldownMode,
          payload.cooldownMode === 'CLINIC_COOLDOWN_DAYS' ? (payload.cooldownDays ?? 30) : null,
          payload.validityMode,
          payload.validityMode === 'FIXED_DATE' ? (payload.validityFixedDate ?? null) : null,
          payload.validityMode === 'RELATIVE_DAYS' ? (payload.validityRelativeDays ?? 14) : null,
          payload.redemptionHardCutoffDate ?? null,
          payload.themePreset,
          JSON.stringify(payload.appearance),
          JSON.stringify(payload.form),
          JSON.stringify(payload.legal),
          JSON.stringify(payload.result),
          nextRevision,
          publishedAtMs,
          nowMs,
          campaignId
        )

      if (isPublishingOrLive) {
        saveSnapshot(sqlite, campaignId, nextRevision, nowMs)
        sqlite.prepare('DELETE FROM spin_holds WHERE campaign_id=?').run(campaignId)
      }
      writeAuditLog(sqlite, {
        category: 'CONFIG',
        action: auditAction,
        actorUserId,
        actorRole,
        entityType: 'campaign',
        entityId: campaignId,
        diff: {
          slug: payload.slug,
          prevStatus: existingCampaign.status,
          nextStatus: resolvedStatus,
          isArchived: resolvedStatus !== 'ACTIVE' && !!existingCampaign.is_archived,
          sectorCount: payload.sectors.filter((s) => s.status !== 'ARCHIVED').length,
          isGuaranteedPrize: payload.isGuaranteedPrize,
        },
        createdAtMs: nowMs,
      })
      return { ok: true }
    }
  )

  return tx.immediate()
}
