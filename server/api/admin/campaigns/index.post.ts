import { randomUUID } from 'node:crypto'
import { backdropPath, presetBackdrop } from '../../../../shared/constants/campaign-art'
import { getPresetById } from '../../../../shared/constants/presets'
import { mechanicLabels } from '../../../../shared/domain/mechanic'
import {
  buildDefaultAppearance,
  buildDefaultLegal,
  buildDefaultResult,
  buildStarterSectors,
  createCampaignSchema,
  defaultFormFields,
} from '../../../../shared/schemas/campaign'
import { getSqlite } from '../../../db/client'
import { writeAuditLog } from '../../../utils/audit'
import {
  getClinicSettingsRow,
  parseCampaignConfigs,
  type DbCampaignRow,
} from '../../../utils/campaign-mapper'
import {
  buildSectorDbValues,
  getExistingSlugs,
  loadAdminCampaignDetail,
} from '../../../utils/campaign-service'
import { parseBodyOrThrow } from '../../../utils/errors'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const body = await parseBodyOrThrow(event, createCampaignSchema, 'editor')

  const sqlite = getSqlite()
  const id = `cmp_${randomUUID().slice(0, 12)}`
  const tx = sqlite.transaction(() => {
    const settings = getClinicSettingsRow(sqlite)
    const nowMs = Date.now()

    const existingSlugs = getExistingSlugs(sqlite)
    let slug =
      body.slug ||
      `reme-${body.presetId.replace(/^reme-/, '').split('-')[0]}-${randomUUID().slice(0, 4)}`
    while (existingSlugs.has(slug)) {
      slug = `reme-${randomUUID().slice(0, 6)}`
    }

    const name =
      body.name || `${mechanicLabels[body.mechanic]} — ${getPresetById(body.presetId).name}`
    const appearance = buildDefaultAppearance(body.presetId, body.mechanic)
    appearance.backgroundImagePath = backdropPath(presetBackdrop(body.presetId).id)
    const form = { fields: defaultFormFields() }
    const legal = buildDefaultLegal()
    // Reuse clinic documents, never offer-specific rules, from the latest live edition.
    const previous = sqlite
      .prepare(
        "SELECT * FROM campaigns WHERE status IN ('ACTIVE','PAUSED') ORDER BY published_at_ms DESC,updated_at_ms DESC LIMIT 1"
      )
      .get() as DbCampaignRow | undefined
    if (previous) {
      const clinic = parseCampaignConfigs(previous).legal
      for (const key of [
        'pdnConsentUrl',
        'privacyPolicyUrl',
        'pdnDocument',
        'privacyDocument',
        'organizerLegalLine',
      ] as const)
        legal[key] = clinic[key]
    }
    const result = buildDefaultResult(settings.default_sqns_booking_url)
    const sectors = buildStarterSectors(body.presetId, body.mechanic)

    sqlite
      .prepare(
        `INSERT INTO campaigns
           (id, slug, name, status, is_archived, is_guaranteed_prize, show_countdown, exhausted_sector_mode, exhausted_alerted, cooldown_mode, validity_mode, validity_relative_days, theme_preset, appearance_config_json, form_config_json, legal_config_json, result_config_json, created_by_user_id, created_at_ms, updated_at_ms)
         VALUES (?, ?, ?, 'DRAFT', 0, 1, 1, 'MARK_DEPLETED', 0, 'INDEPENDENT', 'RELATIVE_DAYS', 14, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        slug,
        name,
        body.presetId,
        JSON.stringify(appearance),
        JSON.stringify(form),
        JSON.stringify(legal),
        JSON.stringify(result),
        user.id,
        nowMs,
        nowMs
      )

    const insSector = sqlite.prepare(
      `INSERT INTO campaign_sectors
         (id, campaign_id, display_order, status, short_label, full_title, color_hex, prize_type, prize_payload_json, offer_rules_json, weight, stock_cap, issued_count, code_mode, code_prefix, low_stock_threshold, created_at_ms, updated_at_ms)
       VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, 0, 'AUTO_GENERATED', 'REME-', ?, ?, ?)`
    )

    sectors.forEach((sec, idx) => {
      const { prizePayloadJson, offerRulesJson } = buildSectorDbValues(sec)
      insSector.run(
        `sec_${randomUUID().slice(0, 12)}`,
        id,
        idx,
        sec.shortLabel,
        sec.fullTitle,
        sec.colorHex,
        sec.prizeType,
        prizePayloadJson,
        offerRulesJson,
        sec.weight,
        sec.stockCap,
        sec.lowStockThreshold,
        nowMs,
        nowMs
      )
    })

    writeAuditLog(sqlite, {
      category: 'CONFIG',
      action: 'CAMPAIGN_CREATE',
      actorUserId: user.id,
      actorRole: user.role,
      entityType: 'campaign',
      entityId: id,
      diff: { slug, presetId: body.presetId },
      createdAtMs: nowMs,
    })
  })

  tx.immediate()

  setResponseStatus(event, 201)
  return {
    campaign: loadAdminCampaignDetail(sqlite, id),
  }
})
