import { createDatabaseHandle, runDatabaseMigrations } from '../../server/db/client'

export function createTestDb(dbPath: string) {
  const handle = createDatabaseHandle(dbPath)
  runDatabaseMigrations(handle)
  const now = Date.now()

  // Provision admin user for FK refs
  handle.sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, role, is_active, created_at, updated_at)
       VALUES ('u-admin', 'Демо Администратор', 'admin@example.test', 1, 'admin_marketer', 1, ?, ?)`
    )
    .run(now, now)
  handle.sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, role, is_active, created_at, updated_at)
       VALUES ('u-rec', 'Демо Ресепшн', 'rec@example.test', 1, 'reception', 1, ?, ?)`
    )
    .run(now, now)

  // Configure a chat ID so Telegram outbox rows are enqueued (PII-free default!)
  handle.sqlite
    .prepare(
      `UPDATE clinic_settings SET telegram_enabled = 1, telegram_chat_ids_json = '["-100123456"]' WHERE id = 1`
    )
    .run()

  return handle
}

export function seedActiveCampaign(
  handle: ReturnType<typeof createDatabaseHandle>,
  opts?: {
    id?: string
    slug?: string
    cooldownMode?: 'INDEPENDENT' | 'CLINIC_COOLDOWN_DAYS'
    cooldownDays?: number | null
    exhaustedMode?: 'MARK_DEPLETED' | 'AUTO_HIDE'
    isGuaranteed?: boolean
    validityMode?: 'FIXED_DATE' | 'RELATIVE_DAYS'
    validityFixedDate?: string | null
    endsAtMs?: number | null
    sectors?: Array<{
      id: string
      shortLabel: string
      weight: number
      stockCap: number | null
      lowStockThreshold?: number
      codeMode?: 'AUTO_GENERATED' | 'STATIC'
      staticCode?: string | null
    }>
  }
) {
  const now = Date.now()
  const id = opts?.id ?? 'cmp-1'
  const slug = opts?.slug ?? 'bellarti-test'
  handle.sqlite
    .prepare(
      `INSERT INTO campaigns
         (id, slug, name, status, is_archived, is_guaranteed_prize, starts_at_ms, ends_at_ms, show_countdown, exhausted_sector_mode, exhausted_alerted, cooldown_mode, cooldown_days, validity_mode, validity_fixed_date, validity_relative_days, theme_preset, appearance_config_json, form_config_json, legal_config_json, result_config_json, published_at_ms, created_by_user_id, created_at_ms, updated_at_ms)
       VALUES (?, ?, 'BELLARTI Test', 'ACTIVE', 0, ?, NULL, ?, 1, ?, 0, ?, ?, ?, ?, 14, 'brandbook-olive', '{}', '{}', '{}', '{}', ?, 'u-admin', ?, ?)`
    )
    .run(
      id,
      slug,
      opts?.isGuaranteed === false ? 0 : 1,
      opts?.endsAtMs ?? null,
      opts?.exhaustedMode ?? 'MARK_DEPLETED',
      opts?.cooldownMode ?? 'INDEPENDENT',
      opts?.cooldownDays ?? null,
      opts?.validityMode ?? 'RELATIVE_DAYS',
      opts?.validityFixedDate ?? null,
      now,
      now,
      now
    )

  handle.sqlite.prepare('UPDATE campaigns SET legal_config_json=? WHERE id=?').run(
    JSON.stringify({
      pdnDocument: 'Test consent',
      privacyDocument: 'Test privacy',
    }),
    id
  )
  const sectors = opts?.sectors ?? [
    { id: `${id}-hero`, shortLabel: '6 000 ₽', weight: 900, stockCap: 1, lowStockThreshold: 1 },
    { id: `${id}-fall`, shortLabel: '1 500 ₽', weight: 100, stockCap: null, lowStockThreshold: 5 },
  ]

  const ins = handle.sqlite.prepare(
    `INSERT INTO campaign_sectors
       (id, campaign_id, display_order, status, short_label, full_title, color_hex, prize_type, prize_payload_json, offer_rules_json, weight, stock_cap, issued_count, code_mode, code_prefix, static_code, low_stock_threshold, created_at_ms, updated_at_ms)
     VALUES (?, ?, ?, 'ACTIVE', ?, ?, '#FFFFFF', 'FIXED_DISCOUNT', ?, '{"eligibleServicesText":"BELLARTI"}', ?, ?, 0, ?, 'REME-', ?, ?, ?, ?)`
  )
  sectors.forEach((s, idx) => {
    ins.run(
      s.id,
      id,
      idx,
      s.shortLabel,
      `Сертификат ${s.shortLabel}`,
      JSON.stringify({ amountRub: Number(s.shortLabel.replace(/[\s₽]/g, '')) || 6000 }),
      s.weight,
      s.stockCap,
      s.codeMode ?? 'AUTO_GENERATED',
      s.staticCode ?? null,
      s.lowStockThreshold ?? 5,
      now,
      now
    )
  })
}
