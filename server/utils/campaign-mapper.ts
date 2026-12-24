import { getAppEnv } from './env'
import { benefitLabel, publicTerms } from '../../shared/domain/public-terms'
import type { SqliteClient } from '../db/client'
import type {
  CampaignStatus,
  CodeMode,
  CooldownMode,
  ExhaustedSectorMode,
  PrizeType,
  ValidityMode,
} from '../../shared/constants/domain'
import { reviewLinks } from '../../shared/domain/after-visit'
import { getPresetById, type PresetId } from '../../shared/constants/presets'
import { effectiveValidity, inviteEvent } from '../../shared/domain/invite'
import { getEffectiveEntitlementStatus } from '../../shared/domain/entitlement-state'
import {
  formatCampaignCountdownMsk,
  formatMskDateLongRu,
  formatMskDateRu,
  formatMskDateTimeRu,
  formatMskDateYmd,
  formatValidityRu,
  issuanceEndMs,
  minimumRetentionDays,
  mskDateEndInclusiveMs,
} from '../../shared/domain/msk'
import { buildSqnsBookingUrl } from '../../shared/domain/sqns'
import { isSectorDepleted, resolveVisibleWheelSectors } from '../../shared/domain/wheel'
import {
  appearanceConfigSchema,
  buildDefaultAppearance,
  buildDefaultLegal,
  buildDefaultResult,
  certificateBookingLabel,
  certificateNote,
  defaultFormFields,
  formConfigSchema,
  legalConfigSchema,
  offerRulesSchema,
  prizePayloadSchema,
  resultConfigSchema,
  resultOverrideSchema,
  type AppearanceConfig,
  type CampaignEditorPayload,
  type FormConfig,
  type InviteEvent,
  type LegalConfig,
  type OfferRules,
  type PrizePayload,
  type ResultConfig,
  type ResultOverride,
  type SectorEditorInput,
} from '../../shared/schemas/campaign'
import type {
  EntitlementViewDTO,
  PublicCampaignDTO,
  PublicSectorDTO,
} from '../../shared/schemas/public'

export interface DbCampaignRow {
  offer_revision: number
  edit_revision: number
  id: string
  slug: string
  name: string
  status: CampaignStatus
  is_archived: number
  is_guaranteed_prize: number
  starts_at_ms: number | null
  ends_at_ms: number | null
  show_countdown: number
  exhausted_sector_mode: ExhaustedSectorMode
  exhausted_alerted: number
  cooldown_mode: CooldownMode
  cooldown_days: number | null
  validity_mode: ValidityMode
  validity_fixed_date: string | null
  validity_relative_days: number | null
  redemption_hard_cutoff_date: string | null
  theme_preset: string
  appearance_config_json: string
  form_config_json: string
  legal_config_json: string
  result_config_json: string
  pending_draft_json: string | null
  published_at_ms: number | null
  created_by_user_id: string | null
  created_at_ms: number
  updated_at_ms: number
}

export interface DbSectorRow {
  id: string
  campaign_id: string
  display_order: number
  status: 'ACTIVE' | 'ARCHIVED'
  short_label: string
  full_title: string
  color_hex: string
  icon_path: string | null
  prize_type: PrizeType
  prize_payload_json: string
  offer_rules_json: string
  weight: number
  stock_cap: number | null
  issued_count: number
  code_mode: CodeMode
  code_prefix: string
  static_code: string | null
  low_stock_threshold: number
  low_stock_alerted: number
  depleted_alerted: number
  result_override_json: string | null
  created_at_ms: number
  updated_at_ms: number
}

interface DbClinicSettingsRow {
  id: number
  telegram_enabled: number
  telegram_chat_ids_json: string
  last_telegram_test_at_ms: number | null
  last_telegram_test_status: string | null
  yandex_metrica_id: string
  vk_pixel_id: string
  default_sqns_booking_url: string
  clinic_ip_allowlist: string
  data_retention_days: number
  review_links_json: string
  updated_at_ms: number
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function normalizePresetId(raw: string | null | undefined): PresetId {
  return getPresetById(raw).id
}

// Accept partial objects from older campaigns, but never issue against an unreadable offer.
function configObject(raw: string) {
  const value = safeJsonParse<unknown>(raw, null)
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function parseCampaignConfigs(
  row: DbCampaignRow,
  variant?: AppearanceConfig['pageLayout']
): {
  valid: boolean
  presetId: PresetId
  appearance: AppearanceConfig
  form: FormConfig
  legal: LegalConfig
  result: ResultConfig
} {
  const presetId = normalizePresetId(row.theme_preset)
  const rawAppearance = configObject(row.appearance_config_json)
  if (
    !row.is_guaranteed_prize &&
    rawAppearance?.metaDescription ===
      'Получите гарантированный подарочный сертификат в клинике эстетической медицины Re’Me.'
  ) {
    delete rawAppearance.metaDescription
  }
  const appearance = appearanceConfigSchema.safeParse({
    ...buildDefaultAppearance(presetId),
    ...rawAppearance,
  })
  if (appearance.success && appearance.data.compareLayouts && variant) {
    appearance.data.pageLayout = variant
  }
  const rawForm = configObject(row.form_config_json)
  const form = formConfigSchema.safeParse({ fields: defaultFormFields('phone'), ...rawForm })
  const rawLegal = configObject(row.legal_config_json)
  // A certificate can be redeemed only once. Preserve the rest of a legacy legal bundle.
  const legal = legalConfigSchema.safeParse({
    ...buildDefaultLegal(),
    ...rawLegal,
    singleUse: true,
  })
  const rawResult = configObject(row.result_config_json)
  const result = resultConfigSchema.safeParse({ ...buildDefaultResult(), ...rawResult })

  return {
    valid: !!(
      rawAppearance &&
      rawForm &&
      rawLegal &&
      rawResult &&
      appearance.success &&
      form.success &&
      legal.success &&
      result.success
    ),
    presetId,
    appearance: appearance.success ? appearance.data : buildDefaultAppearance(presetId),
    form: form.success ? form.data : { fields: defaultFormFields('phone') },
    legal: legal.success ? legal.data : buildDefaultLegal(),
    result: result.success ? result.data : buildDefaultResult(),
  }
}

// Legacy drafts could contain a copied 200-character title in the 180-character
// subtitle, or a zero amount. Isolate these errors so the other conditions survive.
const storedPrizeSchema = prizePayloadSchema.extend({
  amountRub: prizePayloadSchema.shape.amountRub.catch(null),
  percent: prizePayloadSchema.shape.percent.catch(null),
  serviceLine: prizePayloadSchema.shape.serviceLine.catch(''),
})

/** Editor fallbacks must never turn a damaged published prize into a different offer. */
export function validActivePrizes(sqlite: SqliteClient, campaignId: string) {
  const rows = sqlite
    .prepare(
      "SELECT full_title,prize_type,prize_payload_json,offer_rules_json,result_override_json FROM campaign_sectors WHERE campaign_id=? AND status='ACTIVE'"
    )
    .all(campaignId) as DbSectorRow[]
  return rows.every(validPrize)
}

function validPrize(row: DbSectorRow) {
  const payload = prizePayloadSchema.safeParse(configObject(row.prize_payload_json))
  if (!payload.success || !offerRulesSchema.safeParse(configObject(row.offer_rules_json)).success)
    return false
  if (
    row.result_override_json !== null &&
    !resultOverrideSchema.safeParse(configObject(row.result_override_json)).success
  )
    return false
  if (row.prize_type === 'FIXED_DISCOUNT') return !!payload.data.amountRub
  if (row.prize_type === 'PERCENT_DISCOUNT') return !!payload.data.percent
  // Older free-service campaigns used the complete title as the offer.
  return !!(payload.data.giftName || row.full_title.trim())
}

export function parseSectorConfigs(row: DbSectorRow): {
  payload: PrizePayload
  rules: OfferRules
  override: ResultOverride
} {
  const payloadRes = storedPrizeSchema.safeParse(safeJsonParse(row.prize_payload_json, {}))
  const rulesRes = offerRulesSchema.safeParse(safeJsonParse(row.offer_rules_json, {}))
  const overrideRes = resultOverrideSchema.safeParse(safeJsonParse(row.result_override_json, {}))
  return {
    payload: payloadRes.success ? payloadRes.data : {},
    rules: rulesRes.success
      ? rulesRes.data
      : {
          eligibleServicesText: 'Процедуры клиники Re’Me',
          minCheckRub: null,
          stackableWithOtherPromos: false,
          stackableWithLoyaltyBonuses: false,
        },
    override: overrideRes.success ? overrideRes.data : {},
  }
}

/** An unreadable event closes the campaign through `parseCampaignConfigs`, so it has no terms here. */
function campaignEvent(row: DbCampaignRow): InviteEvent | null {
  const saved = configObject(row.appearance_config_json)
  if (saved?.mechanic !== 'invite') return null
  return appearanceConfigSchema.shape.event.safeParse(saved.event).data ?? null
}

export function campaignValidity(row: DbCampaignRow) {
  return effectiveValidity(
    {
      validityMode: row.validity_mode,
      validityFixedDate: row.validity_fixed_date,
      validityRelativeDays: row.validity_relative_days,
      redemptionHardCutoffDate: row.redemption_hard_cutoff_date,
    },
    campaignEvent(row)
  )
}

export function formatValidityDisplay(row: DbCampaignRow): string {
  return formatValidityRu(campaignValidity(row))
}

export function campaignEndMs(row: DbCampaignRow) {
  return issuanceEndMs(row.ends_at_ms, campaignValidity(row))
}

/** Expiry closes issuance without discarding an unpublished draft, unlike an explicit end. */
export function issuanceWindow(row: DbCampaignRow, nowMs: number) {
  const end = campaignEndMs(row)
  if (end !== null && nowMs > end) return 'ended'
  if (row.starts_at_ms !== null && nowMs < row.starts_at_ms) return 'prestart'
  return 'open'
}

export function campaignRetentionDays(row: DbCampaignRow, nowMs: number) {
  return Math.max(
    minimumRetentionDays(campaignValidity(row), Math.max(nowMs, row.starts_at_ms ?? nowMs)),
    row.cooldown_mode === 'CLINIC_COOLDOWN_DAYS' ? (row.cooldown_days ?? Infinity) : 0
  )
}

export function campaignEndLabel(row: DbCampaignRow) {
  const end = campaignEndMs(row)
  return end === null ? 'Бессрочно' : end ? formatMskDateRu(end) : 'Проверьте срок'
}

function sectorRowToEditorInput(row: DbSectorRow): SectorEditorInput {
  const { payload, rules, override } = parseSectorConfigs(row)
  let prizeValue: string
  if (row.prize_type === 'FIXED_DISCOUNT') {
    prizeValue = String(payload.amountRub ?? '')
  } else if (row.prize_type === 'PERCENT_DISCOUNT') {
    prizeValue = String(payload.percent ?? '')
  } else {
    prizeValue = payload.giftName ?? row.short_label
  }

  return {
    id: row.id,
    displayOrder: row.display_order,
    status: row.status,
    shortLabel: row.short_label,
    shortSublabel: payload.shortSublabel ?? '',
    fullTitle: row.full_title,
    serviceLine: payload.serviceLine ?? '',
    colorHex: row.color_hex,
    iconPath: row.icon_path ?? null,
    featured: payload.featured ?? false,
    benefitKind:
      payload.benefitKind ?? (row.prize_type === 'FREE_SERVICE_OR_GIFT' ? 'GIFT' : 'DISCOUNT'),
    valuationRub: payload.valuationRub ?? null,
    prizeType: row.prize_type,
    prizeValue,
    minCheckRub: rules.minCheckRub ?? null,
    maxDiscountRub: payload.maxDiscountRub ?? null,
    eligibleServices: rules.eligibleServicesText || 'Процедуры клиники Re’Me',
    weight: row.weight,
    stockCap: row.stock_cap,
    issuedCount: row.issued_count,
    codeMode: row.code_mode,
    codePrefix: row.code_prefix,
    staticCode: row.static_code ?? null,
    lowStockThreshold: row.low_stock_threshold,
    resultHeadlineOverride: override.headline ?? '',
    resultDescriptionOverride: override.description ?? '',
    bookingLabel: override.bookingLabel,
    sqnsUrlOverride: override.sqnsUrl ?? '',
    resultImagePath: override.imagePath ?? null,
    quizAnswers: rules.quizAnswers,
  }
}

export function campaignRowToEditorPayload(
  row: DbCampaignRow,
  sectorRows: DbSectorRow[]
): CampaignEditorPayload {
  const { presetId, appearance, form, legal, result } = parseCampaignConfigs(row)
  return {
    name: row.name,
    slug: row.slug,
    isGuaranteedPrize: Boolean(row.is_guaranteed_prize),
    startsAtDate: row.starts_at_ms ? formatMskDateYmd(row.starts_at_ms) : null,
    endsAtDate: row.ends_at_ms ? formatMskDateYmd(row.ends_at_ms) : null,
    showCountdown: Boolean(row.show_countdown),
    exhaustedSectorMode: row.exhausted_sector_mode,
    cooldownMode: row.cooldown_mode,
    cooldownDays: row.cooldown_days,
    validityMode: row.validity_mode,
    validityFixedDate: row.validity_fixed_date,
    validityRelativeDays: row.validity_relative_days ?? 14,
    redemptionHardCutoffDate: row.redemption_hard_cutoff_date,
    themePreset: presetId,
    appearance,
    form,
    legal,
    result,
    sectors: sectorRows
      .slice()
      .sort((a, b) => a.display_order - b.display_order)
      .map(sectorRowToEditorInput),
  }
}

/**
 * Select displayable gifts without odds, stock or codes (INV-1.2, AT-01, AT-10).
 */
export function publicWheel(campaign: DbCampaignRow, sectorRows: DbSectorRow[]) {
  // Map DB sectors to WheelSectorInput ONLY in server memory for visibility resolution
  const activeSectorRows = sectorRows
    .filter((s) => s.status === 'ACTIVE')
    .sort((a, b) => a.display_order - b.display_order)

  const hasEligible = activeSectorRows.some(
    (s) => s.weight >= 1 && (s.stock_cap === null || s.issued_count < s.stock_cap)
  )

  const visibleResolved = resolveVisibleWheelSectors(
    activeSectorRows.map((s) => ({
      id: s.id,
      shortLabel: s.short_label,
      colorHex: s.color_hex,
      weight: s.weight,
      stockCap: s.stock_cap,
      issuedCount: s.issued_count,
      status: s.status,
    })),
    campaign.exhausted_sector_mode
  )

  const rowById = new Map(activeSectorRows.map((r) => [r.id, r]))

  // Strict allowlist — NEVER emit weight, stockCap, issuedCount, remainingStock, staticCode, or codePrefix!
  const publicSectors: PublicSectorDTO[] = visibleResolved.map((vis, idx) => {
    const raw = rowById.get(vis.id)!
    const { payload, rules } = parseSectorConfigs(raw)
    return {
      id: raw.id,
      featured: !!payload.featured,
      displayOrder: idx,
      shortLabel: raw.short_label,
      benefitLabel: benefitLabel(payload, raw.short_label),
      shortSublabel: payload.shortSublabel || undefined,
      fullTitle: raw.full_title,
      serviceLine: payload.serviceLine || raw.full_title,
      colorHex: raw.color_hex,
      iconPath: raw.icon_path ?? null,
      isDepleted: isSectorDepleted({ stockCap: raw.stock_cap, issuedCount: raw.issued_count }),
      eligibleServices: rules.eligibleServicesText || 'Процедуры клиники Re’Me',
      minCheckRub: rules.minCheckRub ?? null,
      maxDiscountRub: payload.maxDiscountRub ?? null,
    }
  })

  return { publicSectors, hasEligible }
}

export function buildPublicCampaignDTO(
  campaign: DbCampaignRow,
  sectorRows: DbSectorRow[],
  settings: DbClinicSettingsRow,
  nowMs: number = Date.now(),
  altchaEnabled = false
): PublicCampaignDTO {
  const { valid, presetId, appearance, form, legal, result } = parseCampaignConfigs(campaign)

  const { publicSectors, hasEligible } = publicWheel(campaign, sectorRows)
  const endsAtMs = campaignEndMs(campaign)

  const schedule = issuanceWindow(campaign, nowMs)
  let publicState: PublicCampaignDTO['publicState'] = 'wheel'
  if (campaign.status === 'ENDED' || campaign.status === 'DRAFT' || schedule === 'ended') {
    publicState = 'ended'
  } else if (
    !valid ||
    sectorRows.some((s) => s.status === 'ACTIVE' && !validPrize(s)) ||
    campaign.status === 'PAUSED' ||
    campaignRetentionDays(campaign, nowMs) > settings.data_retention_days
  ) {
    publicState = 'paused'
  } else if (schedule === 'prestart') {
    publicState = 'prestart'
  } else if (!hasEligible) {
    publicState = 'exhausted'
  }

  const event = inviteEvent(appearance)
  const effectiveSqns = buildSqnsBookingUrl(
    result.sqnsBookingUrl || settings.default_sqns_booking_url,
    campaign.slug
  )

  return {
    id: campaign.id,
    slug: campaign.slug,
    name: appearance.headline,
    status: campaign.status,
    publicState,
    // An invitation has no such promise to make: its places may run out.
    isGuaranteedPrize: Boolean(campaign.is_guaranteed_prize) && appearance.mechanic !== 'invite',
    startsAtMs: campaign.starts_at_ms,
    endsAtMs,
    startsAtLabel: campaign.starts_at_ms ? formatMskDateLongRu(campaign.starts_at_ms) : 'Открыта',
    endsAtLabel: campaignEndLabel(campaign),
    revision: campaign.offer_revision,
    updatedAtMs: campaign.updated_at_ms,
    countdownLabel: formatCampaignCountdownMsk(endsAtMs, nowMs),
    expiresDisplay: formatValidityDisplay(campaign),
    // The ticket already names the day of the event: the header does not repeat it.
    showCountdown: Boolean(
      campaign.show_countdown &&
      endsAtMs &&
      !(event && endsAtMs === mskDateEndInclusiveMs(event.date))
    ),
    exhaustedSectorMode: campaign.exhausted_sector_mode,
    event,
    themePreset: presetId,
    appearance: {
      mechanic: appearance.mechanic,
      headerStyle: appearance.headerStyle,
      rimStyle: appearance.rimStyle,
      textMode: appearance.textMode,
      giftMethod: appearance.giftMethod,
      botPhoneRequired: appearance.botPhoneRequired,
      allowRespin: appearance.allowRespin,
      compareLayouts: appearance.compareLayouts,
      pageLayout: appearance.pageLayout,
      // The questions and their answers only: which gift an answer leads to is never published.
      quiz: appearance.mechanic === 'quiz' ? appearance.quiz : undefined,
      headline: appearance.headline,
      ctaLabel: appearance.ctaLabel,
      showLogo: appearance.showLogo,
      backgroundImagePath: appearance.backgroundImagePath ?? null,
      logoImagePath: appearance.logoImagePath ?? null,
      ogImagePath: appearance.ogImagePath ?? null,
      metaTitle: appearance.metaTitle || `${appearance.headline} — Re’Me Clinic`,
      metaDescription: appearance.metaDescription,
    },
    formFields: form.fields,
    legal: publicTerms(legal),
    result: {
      resultHeadline: result.resultHeadline,
      resultDescription: result.resultDescription,
      sqnsBookingUrl: effectiveSqns,
      customEndedHeadline: result.customEndedHeadline || '',
      customEndedDescription: result.customEndedDescription || '',
    },
    sectors: publicSectors,
    analytics: {
      yandexMetricaId: settings.yandex_metrica_id || '',
      vkPixelId: settings.vk_pixel_id || '',
    },
    reviews: reviewLinks(safeJsonParse(settings.review_links_json, {})).length > 0,
    altchaEnabled,
  }
}

export interface FrozenTermsSnapshot extends Pick<
  PrizePayload,
  'amountRub' | 'percent' | 'giftName'
> {
  patientEligibility?: LegalConfig['patientEligibility']
  maxDiscountRub?: number | null
  organizerLegalLine?: string
  rulesSummaryText?: string
  benefitKind?: PrizePayload['benefitKind']
  valuationRub?: number | null
  mode?: AppearanceConfig['pageLayout']
  respun?: boolean
  landing?: number
  revision?: number
  sectorId: string
  shortLabel: string
  serviceLine: string
  fullTitle: string
  prizeType: PrizeType
  eligibleServices: string
  minCheckRub: number | null
  minAge: number
  singleUse: boolean
  nonStackable: boolean
  stackableWithLoyalty: boolean
  transferability: 'PHONE_BOUND' | 'TRANSFERABLE' | 'CODE_BOUND'
  phoneProvided?: boolean
  giftChannel?: 'phone' | 'telegram' | 'max'
  event?: InviteEvent | null
  resultHeadline: string
  resultDescription: string
  resultImagePath: string | null
  bookingLabel?: string
  sqnsBookingUrl: string
  rulesUrl: string
  rulesSha256: string
  originalExpiresAtMs: number
  originalExpiresAtMsk: string
}

export interface DbEntitlementRow {
  id: string
  lead_id: string
  campaign_id: string
  sector_id: string
  opaque_lookup_token: string
  code: string
  code_mode: CodeMode
  status: 'ISSUED' | 'REDEEMED' | 'VOIDED'
  expires_at_ms: number
  terms_snapshot_json: string
  redeemed_at_ms: number | null
  redeemed_by_user_id: string | null
  redemption_note: string | null
  voided_at_ms: number | null
  voided_by_user_id: string | null
  void_reason: string | null
  created_at_ms: number
  /** Joined from leads where the caller needs the reminder switch. */
  lead_marketing_consent?: number | null
}

/** Apply identical legacy defaults at the desk and on the recovered certificate. */
export function frozenConditions(snap: Partial<FrozenTermsSnapshot>) {
  return {
    benefitLabel: benefitLabel(snap, snap.shortLabel ?? ''),
    eligibleServices: snap.eligibleServices || 'Процедуры клиники Re’Me',
    minCheckRub: snap.minCheckRub ?? null,
    maxDiscountRub: snap.maxDiscountRub ?? null,
    minAge: snap.minAge ?? 18,
    singleUse: snap.singleUse ?? true,
    nonStackable: snap.nonStackable ?? true,
    stackableWithLoyalty: snap.stackableWithLoyalty,
    patientEligibility: snap.patientEligibility,
    transferability: snap.transferability ?? 'PHONE_BOUND',
  }
}

export function buildEntitlementViewDTO(
  entitlement: DbEntitlementRow,
  nowMs: number = Date.now()
): EntitlementViewDTO {
  const snap = safeJsonParse<Partial<FrozenTermsSnapshot>>(entitlement.terms_snapshot_json, {})
  const effectiveStatus = getEffectiveEntitlementStatus(
    entitlement.status,
    entitlement.expires_at_ms,
    nowMs
  )
  return {
    id: entitlement.id,
    opaqueLookupToken: entitlement.opaque_lookup_token,
    sectorId: entitlement.sector_id,
    shortLabel: snap.shortLabel || 'Подарок',
    serviceLine: snap.serviceLine || snap.fullTitle || '',
    fullTitle: snap.fullTitle || 'Подарочный сертификат Re’Me Clinic',
    ...frozenConditions(snap),
    prizeType: snap.prizeType || 'FIXED_DISCOUNT',
    code: effectiveStatus === 'VOIDED' ? '' : entitlement.code,
    codeMode: entitlement.code_mode,
    status: effectiveStatus,
    expiresAtMs: entitlement.expires_at_ms,
    expiresAtMskLabel: `до ${formatMskDateLongRu(entitlement.expires_at_ms)} включительно`,
    originalExpiresAtMskLabel:
      snap.originalExpiresAtMsk || formatMskDateTimeRu(entitlement.expires_at_ms),
    redeemedAtMskLabel: entitlement.redeemed_at_ms
      ? formatMskDateLongRu(entitlement.redeemed_at_ms) + ' года'
      : null,
    event: snap.event ?? null,
    revision: snap.revision,
    resultHeadline: snap.resultHeadline || 'Подарочный сертификат',
    resultDescription: certificateNote(snap.resultDescription),
    resultImagePath: snap.resultImagePath ?? null,
    bookingLabel: certificateBookingLabel(snap.bookingLabel),
    sqnsBookingUrl: buildSqnsBookingUrl(snap.sqnsBookingUrl, ''),
    rulesUrl: snap.rulesUrl,
    organizerLegalLine: snap.organizerLegalLine,
    rulesSummaryText: snap.rulesSummaryText,
    phoneProvided: snap.phoneProvided ?? true,
    giftChannel: snap.giftChannel,
    remindersEnabled: Boolean(entitlement.lead_marketing_consent),
  }
}

export function getClinicSettingsRow(sqlite: SqliteClient): DbClinicSettingsRow {
  const row = sqlite.prepare('SELECT * FROM clinic_settings WHERE id = 1').get() as
    DbClinicSettingsRow | undefined
  if (!row) {
    throw new Error('clinic_settings singleton row missing')
  }
  row.default_sqns_booking_url ||= getAppEnv().NUXT_PUBLIC_SQNS_BOOKING_URL
  return row
}
