import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  real,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'

/* -------------------------------------------------------------------------- */
/* Better Auth Managed Tables (email+password)               */
/* -------------------------------------------------------------------------- */

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  role: text('role').notNull().default('reception'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    lastActivityAt: integer('last_activity_at', { mode: 'timestamp_ms' }),
    token: text('token').notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('idx_session_user_id').on(table.userId)]
)

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
    scope: text('scope'),
    password: text('password'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('idx_account_user_id').on(table.userId)]
)

export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
  },
  (table) => [index('idx_verification_identifier').on(table.identifier)]
)

/* -------------------------------------------------------------------------- */
/* Domain tables                                                             */
/* -------------------------------------------------------------------------- */

export const clinicSettings = sqliteTable(
  'clinic_settings',
  {
    id: integer('id').primaryKey().default(1),
    telegramEnabled: integer('telegram_enabled', { mode: 'boolean' }).notNull().default(false),
    telegramChatIdsJson: text('telegram_chat_ids_json').notNull().default('[]'),
    lastTelegramTestAtMs: integer('last_telegram_test_at_ms'),
    lastTelegramTestStatus: text('last_telegram_test_status'),
    yandexMetricaId: text('yandex_metrica_id').notNull().default(''),
    vkPixelId: text('vk_pixel_id').notNull().default(''),
    defaultSqnsBookingUrl: text('default_sqns_booking_url').notNull().default(''),
    clinicIpAllowlist: text('clinic_ip_allowlist').notNull().default(''),
    dataRetentionDays: integer('data_retention_days').notNull().default(365),
    reviewLinksJson: text('review_links_json').notNull().default('{}'),
    updatedAtMs: integer('updated_at_ms').notNull(),
  },
  (table) => [check('chk_clinic_settings_singleton', sql`${table.id} = 1`)]
)

export const campaigns = sqliteTable(
  'campaigns',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    status: text('status').notNull().default('DRAFT'),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    isGuaranteedPrize: integer('is_guaranteed_prize', { mode: 'boolean' }).notNull().default(true),
    startsAtMs: integer('starts_at_ms'),
    endsAtMs: integer('ends_at_ms'),
    showCountdown: integer('show_countdown', { mode: 'boolean' }).notNull().default(true),
    exhaustedSectorMode: text('exhausted_sector_mode').notNull().default('MARK_DEPLETED'),
    exhaustedAlerted: integer('exhausted_alerted', { mode: 'boolean' }).notNull().default(false),
    cooldownMode: text('cooldown_mode').notNull().default('INDEPENDENT'),
    cooldownDays: integer('cooldown_days'),
    validityMode: text('validity_mode').notNull().default('RELATIVE_DAYS'),
    validityFixedDate: text('validity_fixed_date'),
    validityRelativeDays: integer('validity_relative_days'),
    redemptionHardCutoffDate: text('redemption_hard_cutoff_date'),
    themePreset: text('theme_preset').notNull().default('brandbook-olive'),
    appearanceConfigJson: text('appearance_config_json').notNull().default('{}'),
    formConfigJson: text('form_config_json').notNull().default('{}'),
    legalConfigJson: text('legal_config_json').notNull().default('{}'),
    resultConfigJson: text('result_config_json').notNull().default('{}'),
    editRevision: integer('edit_revision').notNull().default(1),
    offerRevision: integer('offer_revision').notNull().default(1),
    pendingDraftJson: text('pending_draft_json'),
    publishedAtMs: integer('published_at_ms'),
    createdByUserId: text('created_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    createdAtMs: integer('created_at_ms').notNull(),
    updatedAtMs: integer('updated_at_ms').notNull(),
  },
  (table) => [
    check('chk_campaigns_status', sql`${table.status} IN ('DRAFT','ACTIVE','PAUSED','ENDED')`),
    check(
      'chk_campaigns_exhausted_mode',
      sql`${table.exhaustedSectorMode} IN ('MARK_DEPLETED','AUTO_HIDE')`
    ),
    check(
      'chk_campaigns_cooldown_mode',
      sql`${table.cooldownMode} IN ('INDEPENDENT','CLINIC_COOLDOWN_DAYS')`
    ),
    check(
      'chk_campaigns_validity_mode',
      sql`${table.validityMode} IN ('FIXED_DATE','RELATIVE_DAYS')`
    ),
    check(
      'chk_campaigns_schedule',
      sql`${table.startsAtMs} IS NULL OR ${table.endsAtMs} IS NULL OR ${table.endsAtMs} > ${table.startsAtMs}`
    ),
  ]
)

export const campaignSectors = sqliteTable(
  'campaign_sectors',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    displayOrder: integer('display_order').notNull().default(0),
    status: text('status').notNull().default('ACTIVE'),
    shortLabel: text('short_label').notNull(),
    fullTitle: text('full_title').notNull(),
    colorHex: text('color_hex').notNull(),
    iconPath: text('icon_path'),
    prizeType: text('prize_type').notNull(),
    prizePayloadJson: text('prize_payload_json').notNull().default('{}'),
    offerRulesJson: text('offer_rules_json').notNull().default('{}'),
    weight: integer('weight').notNull().default(10),
    stockCap: integer('stock_cap'),
    issuedCount: integer('issued_count').notNull().default(0),
    codeMode: text('code_mode').notNull().default('AUTO_GENERATED'),
    codePrefix: text('code_prefix').notNull().default('REME-'),
    staticCode: text('static_code'),
    lowStockThreshold: integer('low_stock_threshold').notNull().default(5),
    lowStockAlerted: integer('low_stock_alerted', { mode: 'boolean' }).notNull().default(false),
    depletedAlerted: integer('depleted_alerted', { mode: 'boolean' }).notNull().default(false),
    resultOverrideJson: text('result_override_json'),
    createdAtMs: integer('created_at_ms').notNull(),
    updatedAtMs: integer('updated_at_ms').notNull(),
  },
  (table) => [
    index('idx_sectors_campaign_order').on(table.campaignId, table.status, table.displayOrder),
    check('chk_sectors_status', sql`${table.status} IN ('ACTIVE','ARCHIVED')`),
    check(
      'chk_sectors_prize_type',
      sql`${table.prizeType} IN ('FIXED_DISCOUNT','PERCENT_DISCOUNT','FREE_SERVICE_OR_GIFT')`
    ),
    check('chk_sectors_weight', sql`${table.weight} BETWEEN 1 AND 9999`),
    check('chk_sectors_stock_cap', sql`${table.stockCap} IS NULL OR ${table.stockCap} >= 1`),
    check(
      'chk_sectors_issued_bounds',
      sql`${table.issuedCount} >= 0 AND (${table.stockCap} IS NULL OR ${table.issuedCount} <= ${table.stockCap})`
    ),
    check('chk_sectors_code_mode', sql`${table.codeMode} IN ('AUTO_GENERATED','STATIC')`),
    check('chk_sectors_no_test_prefix', sql`UPPER(${table.codePrefix}) NOT LIKE 'TEST%'`),
    check(
      'chk_sectors_no_test_static',
      sql`${table.staticCode} IS NULL OR UPPER(${table.staticCode}) NOT LIKE 'TEST%'`
    ),
  ]
)

export const leads = sqliteTable(
  'leads',
  {
    id: text('id').primaryKey(),
    opaqueId: text('opaque_id').notNull().unique(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'restrict' }),
    canonicalPhone: text('canonical_phone'),
    displayName: text('display_name'),
    email: text('email'),
    customFieldsJson: text('custom_fields_json'),
    followUpStatus: text('follow_up_status').notNull().default('NEW'),
    nextContactMs: integer('next_contact_ms'),
    contactAttempts: integer('contact_attempts').notNull().default(0),
    followUpNote: text('follow_up_note'),
    attributionJson: text('attribution_json').notNull().default('{}'),
    consentSnapshotJson: text('consent_snapshot_json').notNull(),
    marketingConsent: integer('marketing_consent', { mode: 'boolean' }).notNull().default(false),
    erasedAtMs: integer('erased_at_ms'),
    erasedByUserId: text('erased_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    createdAtMs: integer('created_at_ms').notNull(),
  },
  (table) => [
    uniqueIndex('uq_leads_campaign_phone')
      .on(table.campaignId, table.canonicalPhone)
      .where(sql`${table.canonicalPhone} IS NOT NULL`),
    index('idx_leads_phone_created')
      .on(table.canonicalPhone, table.createdAtMs)
      .where(sql`${table.canonicalPhone} IS NOT NULL`),
    index('leads_retention')
      .on(table.createdAtMs)
      .where(sql`${table.erasedAtMs} IS NULL`),
    index('idx_leads_campaign_created').on(table.campaignId, table.createdAtMs),
    check(
      'chk_leads_followup_status',
      sql`${table.followUpStatus} IN ('NEW','CONTACTED','BOOKED','WON','LOST')`
    ),
  ]
)

export const entitlements = sqliteTable(
  'entitlements',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id')
      .notNull()
      .unique()
      .references(() => leads.id, { onDelete: 'restrict' }),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'restrict' }),
    sectorId: text('sector_id')
      .notNull()
      .references(() => campaignSectors.id, { onDelete: 'restrict' }),
    idempotencyKeyHash: text('idempotency_key_hash').notNull(),
    idempotencyExpiresAtMs: integer('idempotency_expires_at_ms').notNull(),
    recoveryTokenHash: text('recovery_token_hash'),
    recoveryExpiresAtMs: integer('recovery_expires_at_ms'),
    opaqueLookupToken: text('opaque_lookup_token').notNull().unique(),
    code: text('code').notNull(),
    codeMode: text('code_mode').notNull(),
    status: text('status').notNull().default('ISSUED'),
    expiresAtMs: integer('expires_at_ms').notNull(),
    termsSnapshotJson: text('terms_snapshot_json').notNull(),
    redeemedAtMs: integer('redeemed_at_ms'),
    redeemedByUserId: text('redeemed_by_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    redemptionNote: text('redemption_note'),
    voidedAtMs: integer('voided_at_ms'),
    voidedByUserId: text('voided_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    voidReason: text('void_reason'),
    createdAtMs: integer('created_at_ms').notNull(),
  },
  (table) => [
    uniqueIndex('uq_entitlements_campaign_idempotency').on(
      table.campaignId,
      table.idempotencyKeyHash
    ),
    uniqueIndex('uq_entitlements_auto_code')
      .on(sql`UPPER(${table.code})`)
      .where(sql`${table.codeMode} = 'AUTO_GENERATED'`),
    uniqueIndex('uq_entitlements_recovery')
      .on(table.campaignId, table.recoveryTokenHash)
      .where(sql`${table.recoveryTokenHash} IS NOT NULL`),
    index('entitlements_campaign_period').on(table.campaignId, table.createdAtMs),
    index('entitlements_period').on(table.createdAtMs),
    index('idx_entitlements_code_upper').on(sql`UPPER(${table.code})`),
    index('idx_entitlements_redeemed_by')
      .on(table.redeemedByUserId, table.redeemedAtMs)
      .where(sql`${table.redeemedByUserId} IS NOT NULL`),
    check('chk_entitlements_code_mode', sql`${table.codeMode} IN ('AUTO_GENERATED','STATIC')`),
    check('chk_entitlements_status', sql`${table.status} IN ('ISSUED','REDEEMED','VOIDED')`),
  ]
)

export const telegramDeliveries = sqliteTable(
  'telegram_deliveries',
  {
    id: text('id').primaryKey(),
    eventType: text('event_type').notNull(),
    leadId: text('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    campaignId: text('campaign_id').references(() => campaigns.id, { onDelete: 'set null' }),
    chatId: text('chat_id').notNull(),
    payloadText: text('payload_text').notNull(),
    status: text('status').notNull().default('PENDING'),
    attemptCount: integer('attempt_count').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(5),
    nextAttemptAtMs: integer('next_attempt_at_ms').notNull(),
    sentAtMs: integer('sent_at_ms'),
    lastHttpStatus: integer('last_http_status'),
    lastError: text('last_error'),
    createdAtMs: integer('created_at_ms').notNull(),
    updatedAtMs: integer('updated_at_ms').notNull(),
  },
  (table) => [
    index('idx_tg_outbox_pending')
      .on(table.nextAttemptAtMs)
      .where(sql`${table.status} = 'PENDING'`),
    index('idx_tg_outbox_retention')
      .on(table.updatedAtMs)
      .where(sql`${table.status} IN ('SENT','FAILED','CANCELLED')`),
    index('idx_tg_outbox_lead').on(table.leadId),
    index('outbox_failed_campaign')
      .on(table.campaignId)
      .where(sql`${table.status} = 'FAILED'`),
    check(
      'chk_tg_event_type',
      sql`${table.eventType} IN ('LEAD_WON','LOW_STOCK','EXHAUSTED','TEST','OPS_ALERT')`
    ),
    check('chk_tg_status', sql`${table.status} IN ('PENDING','SENT','FAILED','CANCELLED')`),
  ]
)

export const campaignEvents = sqliteTable(
  'campaign_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    deviceType: text('device_type'),
    readyMs: integer('ready_ms'),
    createdAtMs: integer('created_at_ms').notNull(),
  },
  (table) => [
    index('events_retention').on(table.createdAtMs),
    index('idx_events_campaign_type_created').on(
      table.campaignId,
      table.eventType,
      table.createdAtMs
    ),
    check(
      'chk_events_type',
      sql`${table.eventType} IN ('wheel_open','wheel_lead_submit','wheel_spin','sqns_booking_click')`
    ),
    check(
      'chk_events_device',
      sql`${table.deviceType} IS NULL OR ${table.deviceType} IN ('mobile','tablet','desktop')`
    ),
  ]
)

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    category: text('category').notNull(),
    action: text('action').notNull(),
    actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
    actorRole: text('actor_role'),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    reason: text('reason'),
    diffJson: text('diff_json'),
    createdAtMs: integer('created_at_ms').notNull(),
  },
  (table) => [
    index('idx_audit_category_created').on(table.category, table.createdAtMs),
    index('idx_audit_entity').on(table.entityType, table.entityId, table.createdAtMs),
    check('chk_audit_category', sql`${table.category} IN ('CONFIG','ENTITLEMENT','ACCESS','AUTH')`),
  ]
)

export const spinHolds = sqliteTable(
  'spin_holds',
  {
    tokenHash: text('token_hash').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    sectorId: text('sector_id').notNull(),
    landing: real('landing').notNull(),
    respun: integer('respun').notNull().default(0),
    firstSectorId: text('first_sector_id'),
    firstLanding: real('first_landing'),
    expiresMs: integer('expires_ms').notNull(),
    contactTag: text('contact_tag'),
    attemptHash: text('attempt_hash'),
  },
  (t) => [
    index('hold_inventory').on(t.campaignId, t.sectorId, t.expiresMs),
    index('hold_first_inventory')
      .on(t.campaignId, t.firstSectorId, t.expiresMs)
      .where(sql`${t.firstSectorId} IS NOT NULL`),
    index('hold_expiry').on(t.expiresMs),
    uniqueIndex('hold_attempt').on(t.attemptHash),
    check('hold_landing', sql`${t.landing} BETWEEN 0.12 AND 0.88`),
    check('hold_retry', sql`${t.respun} IN (0,1)`),
    check(
      'hold_first_prize',
      sql`(${t.firstSectorId} IS NULL AND ${t.firstLanding} IS NULL) OR
      (${t.respun}=1 AND ${t.firstSectorId} IS NOT NULL AND ${t.firstSectorId}<>${t.sectorId}
      AND ${t.firstLanding} IS NOT NULL AND ${t.firstLanding} BETWEEN 0.12 AND 0.88)`
    ),
  ]
)

// The browser's reservation credential never travels to a messenger.
export const giftLinks = sqliteTable('gift_links', {
  holdHash: text('hold_hash')
    .primaryKey()
    .references(() => spinHolds.tokenHash, { onDelete: 'cascade' }),
  startHash: text('start_hash').notNull().unique(),
  channel: text('channel').notNull(),
  accountHash: text('account_hash').unique(),
  contextJson: text('context_json').notNull(),
  recoveryHash: text('recovery_hash').notNull(),
  createdMs: integer('created_ms').notNull(),
})

export const giftDeliveries = sqliteTable(
  'gift_deliveries',
  {
    leadId: text('lead_id')
      .primaryKey()
      .references(() => leads.id, { onDelete: 'cascade' }),
    accountHash: text('account_hash').notNull(),
    channel: text('channel').notNull(),
    recipient: text('recipient'),
    attempts: integer('attempts').notNull().default(0),
    nextMs: integer('next_ms').notNull(),
    sentMs: integer('sent_ms'),
  },
  (t) => [
    index('gift_account').on(t.accountHash),
    index('gift_pending')
      .on(t.nextMs)
      .where(sql`${t.recipient} IS NOT NULL`),
  ]
)

export const journeys = sqliteTable(
  'journeys',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    mode: text('mode').notNull(),
    startedMs: integer('started_ms').notNull(),
    comparisonRevision: integer('comparison_revision'),
    focusedMs: integer('focused_ms'),
    inputMs: integer('input_ms'),
    errorMs: integer('error_ms'),
    spinMs: integer('spin_ms'),
    respinMs: integer('respin_ms'),
    issuedMs: integer('issued_ms'),
    landedMs: integer('landed_ms'),
    shownMs: integer('shown_ms'),
    copiedMs: integer('copied_ms'),
    downloadedMs: integer('downloaded_ms'),
    clickedMs: integer('clicked_ms'),
    bookedMs: integer('booked_ms'),
    visitedMs: integer('visited_ms'),
    visitedBy: text('visited_by'),
    visitedSource: text('visited_source'),
    contactedMs: integer('contacted_ms'),
    /** The guest took a link to a gift bot; with no issue, the chat was abandoned. */
    botLinkMs: integer('bot_link_ms'),
    botChannel: text('bot_channel'),
    untracked: integer('untracked', { mode: 'boolean' }).notNull().default(false),
    errorKind: text('error_kind'),
    rejection: text('rejection'),
    leadId: text('lead_id')
      .unique()
      .references(() => leads.id, { onDelete: 'cascade' }),
  },
  (t) => [
    index('journeys_period').on(t.startedMs, t.campaignId),
    index('journeys_campaign_period').on(t.campaignId, t.startedMs),
    check('journey_mode', sql`${t.mode} IN ('form_first','spin_first')`),
  ]
)
export const followUpCalls = sqliteTable(
  'follow_up_calls',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    leadId: text('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
    outcome: text('outcome').notNull(),
    calledMs: integer('called_ms').notNull(),
    nextContactMs: integer('next_contact_ms'),
  },
  (t) => [
    index('calls_lead').on(t.leadId, t.calledMs),
    check('call_outcome', sql`${t.outcome} IN ('NO_ANSWER','CONTACTED','BOOKED','LOST')`),
  ]
)

export const policyEditions = sqliteTable('policy_editions', {
  sha256: text('sha256').primaryKey(),
  contentJson: text('content_json').notNull(),
})

export const campaignVersions = sqliteTable(
  'campaign_versions',
  {
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    publishedMs: integer('published_ms').notNull(),
    payloadJson: text('payload_json').notNull(),
  },
  (t) => [primaryKey({ columns: [t.campaignId, t.revision] })]
)
