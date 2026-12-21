import { randomUUID } from 'node:crypto'
import { getSqlite } from '../../../../db/client'
import { writeAuditLog } from '../../../../utils/audit'
import type { DbCampaignRow, DbSectorRow } from '../../../../utils/campaign-mapper'
import { getExistingSlugs, loadAdminCampaignDetail } from '../../../../utils/campaign-service'
import { throwApiError } from '../../../../utils/errors'
import { requireStaff } from '../../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  const { user } = await requireStaff(event, { roles: ['admin_marketer'] })
  const id = getRouterParam(event, 'id')
  if (!id) {
    throwApiError(event, {
      statusCode: 404,
      code: 'CAMPAIGN_NOT_FOUND',
      message: 'Акция не найдена.',
    })
  }

  const sqlite = getSqlite()
  const newId = `cmp_${randomUUID().slice(0, 12)}`
  const tx = sqlite.transaction(() => {
    const src = sqlite.prepare('SELECT * FROM campaigns WHERE id = ?').get(id) as
      DbCampaignRow | undefined
    if (!src) {
      throwApiError(event, {
        statusCode: 404,
        code: 'CAMPAIGN_NOT_FOUND',
        message: 'Акция не найдена.',
      })
    }

    const srcSectors = sqlite
      .prepare(
        "SELECT * FROM campaign_sectors WHERE campaign_id = ? AND status = 'ACTIVE' ORDER BY display_order ASC"
      )
      .all(id) as DbSectorRow[]

    const existingSlugs = getExistingSlugs(sqlite)
    const baseSlug = src.slug.replace(/-copy.*$/, '').slice(0, 48)
    let newSlug = `${baseSlug}-copy`
    let suffix = 2
    while (existingSlugs.has(newSlug)) {
      newSlug = `${baseSlug}-copy-${suffix++}`
    }

    const nowMs = Date.now()

    // DEC-09: Clone copies appearance, sectors/weights/terms, form, result & legal into fresh DRAFT
    // with issued_count = 0 and blank schedule dates!
    sqlite
      .prepare(
        `INSERT INTO campaigns
           (id, slug, name, status, is_archived, is_guaranteed_prize, starts_at_ms, ends_at_ms, show_countdown, exhausted_sector_mode, exhausted_alerted, cooldown_mode, cooldown_days, validity_mode, validity_fixed_date, validity_relative_days, redemption_hard_cutoff_date, theme_preset, appearance_config_json, form_config_json, legal_config_json, result_config_json, published_at_ms, created_by_user_id, created_at_ms, updated_at_ms)
         VALUES (?, ?, ?, 'DRAFT', 0, ?, NULL, NULL, ?, ?, 0, ?, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
      )
      .run(
        newId,
        newSlug,
        `${src.name} (копия)`.slice(0, 120),
        src.is_guaranteed_prize,
        src.show_countdown,
        src.exhausted_sector_mode,
        src.cooldown_mode,
        src.cooldown_days,
        src.validity_mode === 'FIXED_DATE' ? 'RELATIVE_DAYS' : src.validity_mode,
        src.validity_relative_days ?? 14,
        src.theme_preset,
        src.appearance_config_json,
        src.form_config_json,
        src.legal_config_json,
        src.result_config_json,
        user.id,
        nowMs,
        nowMs
      )

    const insSec = sqlite.prepare(
      `INSERT INTO campaign_sectors
         (id, campaign_id, display_order, status, short_label, full_title, color_hex, icon_path, prize_type, prize_payload_json, offer_rules_json, weight, stock_cap, issued_count, code_mode, code_prefix, static_code, low_stock_threshold, low_stock_alerted, depleted_alerted, result_override_json, created_at_ms, updated_at_ms)
       VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, 0, ?, ?, ?)`
    )

    srcSectors.forEach((sec, idx) => {
      insSec.run(
        `sec_${randomUUID().slice(0, 12)}`,
        newId,
        idx,
        sec.short_label,
        sec.full_title,
        sec.color_hex,
        sec.icon_path,
        sec.prize_type,
        sec.prize_payload_json,
        sec.offer_rules_json,
        sec.weight,
        sec.stock_cap,
        sec.code_mode,
        sec.code_prefix,
        sec.static_code,
        sec.low_stock_threshold,
        sec.result_override_json,
        nowMs,
        nowMs
      )
    })

    writeAuditLog(sqlite, {
      category: 'CONFIG',
      action: 'CAMPAIGN_CLONE',
      actorUserId: user.id,
      actorRole: user.role,
      entityType: 'campaign',
      entityId: newId,
      diff: { sourceCampaignId: id, newSlug },
      createdAtMs: nowMs,
    })
  })

  tx.immediate()
  setResponseStatus(event, 201)
  return { campaign: loadAdminCampaignDetail(sqlite, newId) }
})
