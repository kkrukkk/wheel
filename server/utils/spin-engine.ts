import { allowsWebClaim, enabledBots, type BotChannel } from '../../shared/domain/gift-delivery'
import { formatLeadWonTelegramText } from '../../shared/domain/telegram'
import { markJourney } from './journeys'
import { cleanAttribution } from '../../shared/domain/attribution'
import type { LayoutVariant } from './layout-comparison'
import {
  drawSector,
  drawPool,
  readHold,
  readHoldByHash,
  selectedLanding,
  phoneBlocked,
  contactTag,
  hasAvailableStock,
} from './spin-holds'
import { randomUUID } from 'node:crypto'
import { heldRecoveryCredential, recoveryCredential } from './recovery'
import type { SqliteClient } from '../db/client'
import { chatConsentText, PDN_CONSENT } from '../../shared/constants/domain'
import { computeEntitlementExpiryMs, formatMskDateTimeRu } from '../../shared/domain/msk'
import { inviteEvent } from '../../shared/domain/invite'
import { buildSqnsBookingUrl } from '../../shared/domain/sqns'
import { checkContactFields, type ContactFields } from '../../shared/domain/contact-form'
import type { EntitlementViewDTO, PrizeSelection } from '../../shared/schemas/public'
import { writeAuditLog } from './audit'
import { isSqliteBusy, SERVICE_BUSY } from './errors'
import {
  buildEntitlementViewDTO,
  issuanceWindow,
  campaignValidity,
  campaignRetentionDays,
  getClinicSettingsRow,
  parseCampaignConfigs,
  parseSectorConfigs,
  validActivePrizes,
  type DbCampaignRow,
  type DbEntitlementRow,
  type FrozenTermsSnapshot,
} from './campaign-mapper'
import {
  generateOpaqueToken,
  generateSafeLandingRatio,
  generateUnambiguousCode,
  sha256Hex,
} from './crypto'
import {
  enqueueTelegramDeliveries,
  formatExhaustedTelegramText,
  formatLowStockTelegramText,
  getConfiguredTelegramChatIds,
} from './telegram-outbox'

const IDEMPOTENCY_WINDOW_MS = 15 * 60 * 1000 // 15 min active retry replay window
const MAX_RECOVERY_TTL_MS = 30 * 24 * 60 * 60 * 1000 // 30 days bounded recovery TTL (A3)

export interface SpinEngineInput {
  revision?: number
  journey?: string
  variant?: LayoutVariant
  untracked?: boolean
  token?: string
  selection?: PrizeSelection
  campaignSlug: string
  idempotencyKey: string
  canonicalPhone: string | null
  /** Server only, never populated from a browser payload. */
  bot?: {
    channel: BotChannel
    accountHash: string
    recipient: string
    holdHash: string
    recoveryHash: string
    consentMs: number
  }
  submittedFields?: ContactFields
  displayName?: string
  email?: string
  customFields?: Record<string, string>
  pdnConsent: true
  attribution?: {
    utmSource?: string
    utmMedium?: string
    utmCampaign?: string
    utmContent?: string
    utmTerm?: string
    yclid?: string
    gclid?: string
    fbclid?: string
    rbClickid?: string
    ymUid?: string
    entryUrl?: string
    referrer?: string
    deviceType?: 'mobile' | 'tablet' | 'desktop'
  }
  clientIp: string
  userAgent: string
}

export type SpinEngineResult =
  | {
      ok: true
      replayed: boolean
      winningSectorId: string
      landingOffsetRatio: number
      recoverySecret: string | null
      recoveryMaxAgeSec: number
      entitlement: EntitlementViewDTO
      leadOpaqueId: string
    }
  | {
      ok: false
      statusCode: number
      code:
        | 'OFFER_CHANGED'
        | 'VALIDATION_ERROR'
        | 'HOLD_EXPIRED'
        | 'PHONE_REQUIRED'
        | 'BUSY'
        | 'SERVICE_BUSY'
        | 'CAMPAIGN_NOT_FOUND'
        | 'CAMPAIGN_PAUSED'
        | 'CAMPAIGN_NOT_STARTED'
        | 'CAMPAIGN_ENDED'
        | 'CAMPAIGN_EXHAUSTED'
        | 'ALREADY_PARTICIPATED'
        | 'ENTITLEMENT_REVOKED'
      message: string
    }

/**
 * Authoritative synchronous BEGIN IMMEDIATE SQLite spin commit engine.
 * Guarantees:
 * - A2: Re-reads idempotency_key_hash FIRST inside BEGIN IMMEDIATE
 * - INV-8.3: Re-validates campaign ACTIVE + MSK window (0 PDn saved on reject)
 * - A1: Atomic within-campaign + cross-campaign CLINIC_COOLDOWN_DAYS phone dedup
 * - INV-1.1 / INV-1.3: Server CSPRNG crypto.randomInt draw; new landing ratios in [0.20, 0.80],
 *   inside the allowed [0.12, 0.88] band
 * - INV-3.1 / INV-3.2 / A11: Atomic stock decrement + unique >=8-char unambiguous code retry
 * - INV-3.5 / A9: Deduplicated LOW_STOCK / DEPLETED / EXHAUSTED Telegram alerts
 * - INV-8.1: Frozen terms_snapshot_json & consent_snapshot_json
 * - A3: Bounded revocable recovery token hash (never stored plaintext)
 * - A16: Server-side wheel_lead_submit funnel event
 * - INV-9.5 / A4: PII-free append-only audit_logs(ENTITLEMENT / ISSUED)
 */
export function executeAtomicSpin(
  sqlite: SqliteClient,
  input: SpinEngineInput,
  opts?: { nowMs?: number; appOrigin?: string }
): SpinEngineResult {
  const appOrigin = opts?.appOrigin ?? 'http://localhost:3000'
  const idempHash = sha256Hex(input.idempotencyKey)

  const tx = sqlite.transaction((): SpinEngineResult => {
    const nowMs = opts?.nowMs ?? Date.now()
    const campaign = sqlite
      .prepare('SELECT * FROM campaigns WHERE slug = ?')
      .get(input.campaignSlug) as DbCampaignRow | undefined

    if (!campaign || campaign.status === 'DRAFT') {
      return {
        ok: false,
        statusCode: 404,
        code: 'CAMPAIGN_NOT_FOUND',
        message: 'Акция не найдена.',
      }
    }

    // 1. A2 / INV-5.1: Re-read idempotency_key_hash FIRST inside BEGIN IMMEDIATE
    const existingEntitlement = sqlite
      .prepare(
        `SELECT e.*, l.canonical_phone,(SELECT account_hash FROM gift_deliveries WHERE lead_id=l.id) AS bot_account,l.display_name,l.email,l.custom_fields_json,l.opaque_id AS lead_opaque_id, l.erased_at_ms AS lead_erased_at_ms,
                l.marketing_consent AS lead_marketing_consent
         FROM entitlements e
         JOIN leads l ON l.id = e.lead_id
         WHERE e.campaign_id = ? AND e.idempotency_key_hash = ?`
      )
      .get(campaign.id, idempHash) as
      | (DbEntitlementRow & {
          idempotency_expires_at_ms: number
          recovery_token_hash: string | null
          recovery_expires_at_ms: number | null
          canonical_phone: string | null
          bot_account: string | null
          display_name: string | null
          email: string | null
          custom_fields_json: string | null
          lead_opaque_id: string
          lead_erased_at_ms: number | null
        })
      | undefined

    if (existingEntitlement) {
      if (
        existingEntitlement.status === 'VOIDED' ||
        existingEntitlement.lead_erased_at_ms !== null
      ) {
        return {
          ok: false,
          statusCode: 410,
          code: 'ENTITLEMENT_REVOKED',
          message: 'Сертификат аннулирован и больше недоступен.',
        }
      }

      // Enforce bounded 15-minute idempotency retry window (A2, A3, INV-5.2).
      // Past window, never replay promo code — return standard zero-disclosure 409.
      const original = JSON.parse(existingEntitlement.terms_snapshot_json) as FrozenTermsSnapshot
      const submitted = input.submittedFields
      const savedFields = JSON.parse(
        existingEntitlement.custom_fields_json ?? '{}'
      ) as Partial<ContactFields> & { visitType?: string }
      if (
        (existingEntitlement.bot_account ?? undefined) !== input.bot?.accountHash ||
        existingEntitlement.canonical_phone !== input.canonicalPhone ||
        (existingEntitlement.display_name ?? '') !==
          (submitted?.name ?? input.displayName?.trim() ?? '') ||
        (existingEntitlement.email ?? '') !== (submitted?.email ?? input.email?.trim() ?? '') ||
        (savedFields.messenger ?? '') !==
          (submitted?.messenger ?? input.customFields?.messenger ?? '') ||
        (savedFields.visit_type ?? savedFields.visitType ?? '') !==
          (submitted?.visit_type ?? input.customFields?.visit_type ?? '') ||
        (input.selection &&
          (input.selection.sectorId !== existingEntitlement.sector_id ||
            input.selection.respun !== original.respun)) ||
        nowMs >= existingEntitlement.idempotency_expires_at_ms
      ) {
        return {
          ok: false,
          statusCode: 409,
          code: 'ALREADY_PARTICIPATED',
          message:
            'Вы уже участвовали в этой акции. Если вы потеряли промокод, просто назовите ваш номер телефона администратору Re’Me Clinic.',
        }
      }

      const recoveryExpiresAtMs = existingEntitlement.recovery_expires_at_ms
      const recoveryMaxAgeSec = Math.max(0, Math.ceil(((recoveryExpiresAtMs ?? 0) - nowMs) / 1000))
      let recoverySecret = null
      if (recoveryMaxAgeSec && existingEntitlement.recovery_token_hash) {
        const candidates = [recoveryCredential(existingEntitlement.id, input.idempotencyKey)]
        if (input.token) candidates.push(heldRecoveryCredential(input.campaignSlug, input.token))
        // Never replace a previously issued credential (e.g. after the hold cookie was consumed).
        recoverySecret =
          candidates.find((s) => sha256Hex(s) === existingEntitlement.recovery_token_hash) ?? null
      }

      return {
        ok: true,
        replayed: true,
        winningSectorId: existingEntitlement.sector_id,
        landingOffsetRatio: original.landing ?? 0.5,
        recoverySecret,
        recoveryMaxAgeSec,
        entitlement: buildEntitlementViewDTO(existingEntitlement, nowMs),
        leadOpaqueId: existingEntitlement.lead_opaque_id,
      }
    }

    // 2. INV-8.3: Re-validate campaign status & MSK schedule window BEFORE any PDn persistence
    const schedule = issuanceWindow(campaign, nowMs)
    if (campaign.status === 'PAUSED' && schedule !== 'ended') {
      return {
        ok: false,
        statusCode: 409,
        code: 'CAMPAIGN_PAUSED',
        message: 'Акция временно приостановлена. Попробуйте чуть позже.',
      }
    }
    if (campaign.status === 'ENDED' || schedule === 'ended') {
      return {
        ok: false,
        statusCode: 409,
        code: 'CAMPAIGN_ENDED',
        message: 'Акция уже завершена. Выдача сертификатов остановлена.',
      }
    }
    if (schedule === 'prestart') {
      return {
        ok: false,
        statusCode: 409,
        code: 'CAMPAIGN_NOT_STARTED',
        message: 'Акция ещё не началась.',
      }
    }
    const settings = getClinicSettingsRow(sqlite)
    const { valid, appearance, legal, result, form } = parseCampaignConfigs(campaign, input.variant)
    if (
      !valid ||
      !validActivePrizes(sqlite, campaign.id) ||
      campaignRetentionDays(campaign, nowMs) > settings.data_retention_days
    )
      return {
        ok: false,
        statusCode: 409,
        code: 'CAMPAIGN_PAUSED',
        message: 'Акция временно приостановлена. Попробуйте чуть позже.',
      }
    if (
      (input.revision !== undefined && input.revision !== campaign.offer_revision) ||
      (appearance.compareLayouts && !input.variant)
    )
      return {
        ok: false,
        statusCode: 409,
        code: 'OFFER_CHANGED',
        message: 'Условия изменились. Обновите страницу.',
      }
    const bot = input.bot
    const allowed = bot
      ? enabledBots(appearance.giftMethod).includes(bot.channel) &&
        appearance.pageLayout === 'spin_first' &&
        appearance.botPhoneRequired === Boolean(input.canonicalPhone)
      : allowsWebClaim(appearance.giftMethod) && Boolean(input.canonicalPhone)
    if (!allowed)
      return {
        ok: false,
        statusCode: 409,
        code: 'OFFER_CHANGED',
        message: 'Способ получения изменился. Обновите страницу акции.',
      }
    if (input.submittedFields) {
      const { errors, values } = checkContactFields(form.fields, input.submittedFields)
      const message = Object.values(errors)[0]
      if (message) return { ok: false, statusCode: 400, code: 'VALIDATION_ERROR', message }
      // Silently discarding a supplied but disabled field makes the very same retry
      // differ from the saved contact. Do not accept data outside the published form.
      const submitted = input.submittedFields
      if (
        (Object.keys(values) as (keyof ContactFields)[]).some(
          (key) => values[key] !== submitted[key]
        )
      )
        return {
          ok: false,
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'Проверьте поля формы и отправьте её заново.',
        }
      const customFields: Record<string, string> = {}
      if (values.messenger) customFields.messenger = values.messenger
      if (values.visit_type) customFields.visitType = values.visit_type
      input = { ...input, displayName: values.name, email: values.email, customFields }
    }
    const needsHold = appearance.pageLayout === 'spin_first' || appearance.allowRespin
    if (!needsHold && input.selection)
      return {
        ok: false,
        statusCode: 409,
        code: 'OFFER_CHANGED',
        message: 'Условия изменились. Обновите страницу.',
      }
    const hold = bot
      ? readHoldByHash(sqlite, campaign, bot.holdHash, nowMs)
      : needsHold
        ? readHold(sqlite, campaign, input.token, nowMs)
        : undefined
    if (
      hold?.contact_tag &&
      (!input.token ||
        !input.canonicalPhone ||
        hold.contact_tag !== contactTag(input.token, input.canonicalPhone))
    ) {
      return {
        ok: false,
        statusCode: 409,
        code: 'PHONE_REQUIRED',
        message: 'Укажите номер телефона, с которым вы участвовали в акции.',
      }
    }
    if (
      bot &&
      sqlite
        .prepare(
          `SELECT 1 FROM gift_deliveries d JOIN leads l ON l.id=d.lead_id
      WHERE d.account_hash=? AND (l.campaign_id=? OR l.created_at_ms>=?) LIMIT 1`
        )
        .get(
          bot.accountHash,
          campaign.id,
          campaign.cooldown_mode === 'CLINIC_COOLDOWN_DAYS' && campaign.cooldown_days
            ? nowMs - campaign.cooldown_days * 86400000
            : null
        )
    )
      return {
        ok: false,
        statusCode: 409,
        code: 'ALREADY_PARTICIPATED',
        message: 'Этот аккаунт уже участвовал в акции или действует перерыв между подарками.',
      }
    if (input.canonicalPhone && phoneBlocked(sqlite, campaign, input.canonicalPhone, nowMs)) {
      // A competing tab claimed this phone. Its bound hold can no longer be used.
      if (hold?.contact_tag)
        sqlite.prepare('DELETE FROM spin_holds WHERE token_hash=?').run(hold.token_hash)
      return {
        ok: false,
        statusCode: 409,
        code: 'ALREADY_PARTICIPATED',
        message: 'Этот номер уже участвовал в акции. Назовите его администратору клиники.',
      }
    }
    const selected = hold && selectedLanding(hold, input.selection)
    if (needsHold && !selected) {
      return {
        ok: false,
        statusCode: 409,
        code: 'HOLD_EXPIRED',
        message: 'Бронь больше не действует. Попробуйте снова.',
      }
    }
    const eligibleSectors = drawPool(sqlite, campaign, nowMs, hold?.token_hash)
    const tgConfig = getConfiguredTelegramChatIds(sqlite, settings)

    /** Says once that the campaign is out of gifts, and whether this call was that once. */
    const notifyExhaustion = () => {
      if (campaign.exhausted_alerted) return false
      sqlite
        .prepare('UPDATE campaigns SET exhausted_alerted = 1, updated_at_ms = ? WHERE id = ?')
        .run(nowMs, campaign.id)
      if (tgConfig.enabled && tgConfig.chatIds.length > 0) {
        enqueueTelegramDeliveries(sqlite, {
          eventType: 'EXHAUSTED',
          chatIds: tgConfig.chatIds,
          campaignId: campaign.id,
          payloadText: formatExhaustedTelegramText({
            campaignName: campaign.name,
            campaignId: campaign.id,
            appOrigin,
          }),
          nowMs,
        })
      }
      return true
    }

    if (eligibleSectors.length === 0) {
      if (hasAvailableStock(sqlite, campaign.id))
        return {
          ok: false,
          statusCode: 409,
          code: 'BUSY',
          message: 'Все подарки временно забронированы.',
        }
      notifyExhaustion()
      return {
        ok: false,
        statusCode: 409,
        code: 'CAMPAIGN_EXHAUSTED',
        message: 'Подарки акции закончились.',
      }
    }

    const chosen = selected
      ? eligibleSectors.find((s) => s.id === selected.winningSectorId)
      : drawSector(eligibleSectors)
    if (!chosen)
      return {
        ok: false,
        statusCode: 409,
        code: 'HOLD_EXPIRED',
        message: 'Подарок больше недоступен. Обновите страницу.',
      }
    if (!input.canonicalPhone && chosen.code_mode === 'STATIC')
      return {
        ok: false,
        statusCode: 409,
        code: 'PHONE_REQUIRED',
        message: 'Для общего промокода нужен телефон.',
      }
    const landing = selected?.landingOffsetRatio ?? generateSafeLandingRatio()
    if (hold) sqlite.prepare('DELETE FROM spin_holds WHERE token_hash=?').run(hold.token_hash)

    // 5. Atomic stock decrement (INV-3.1, INV-3.2)
    const updateRes = sqlite
      .prepare(
        `UPDATE campaign_sectors
         SET issued_count = issued_count + 1, updated_at_ms = ?
         WHERE id = ? AND (stock_cap IS NULL OR issued_count < stock_cap)`
      )
      .run(nowMs, chosen.id)

    if (updateRes.changes !== 1) {
      throw new Error('Unexpected inventory contention inside BEGIN IMMEDIATE')
    }

    const newIssuedCount = chosen.issued_count + 1

    // 6. Deduplicated LOW_STOCK & DEPLETED alerts (INV-3.5, A9)
    if (chosen.stock_cap !== null) {
      const remaining = chosen.stock_cap - newIssuedCount
      // The end of the last gift is the end of the campaign: one message says both.
      const closed =
        remaining === 0 && !hasAvailableStock(sqlite, campaign.id) && notifyExhaustion()
      if (remaining === 0 && !chosen.depleted_alerted) {
        sqlite
          .prepare(
            'UPDATE campaign_sectors SET depleted_alerted = 1, low_stock_alerted = 1 WHERE id = ?'
          )
          .run(chosen.id)
        if (!closed && tgConfig.enabled && tgConfig.chatIds.length > 0) {
          enqueueTelegramDeliveries(sqlite, {
            eventType: 'LOW_STOCK',
            chatIds: tgConfig.chatIds,
            campaignId: campaign.id,
            payloadText: formatLowStockTelegramText({
              campaignName: campaign.name,
              sectorLabel: chosen.short_label,
              remaining: 0,
              stockCap: chosen.stock_cap,
              campaignId: campaign.id,
              appOrigin,
            }),
            nowMs,
          })
        }
      } else if (
        remaining > 0 &&
        remaining <= chosen.low_stock_threshold &&
        !chosen.low_stock_alerted
      ) {
        sqlite
          .prepare('UPDATE campaign_sectors SET low_stock_alerted = 1 WHERE id = ?')
          .run(chosen.id)
        if (tgConfig.enabled && tgConfig.chatIds.length > 0) {
          enqueueTelegramDeliveries(sqlite, {
            eventType: 'LOW_STOCK',
            chatIds: tgConfig.chatIds,
            campaignId: campaign.id,
            payloadText: formatLowStockTelegramText({
              campaignName: campaign.name,
              sectorLabel: chosen.short_label,
              remaining,
              stockCap: chosen.stock_cap,
              campaignId: campaign.id,
              appOrigin,
            }),
            nowMs,
          })
        }
      }
    }

    // 7. Compute frozen snapshots & inclusive MSK expiry (INV-7.2, INV-8.1)
    const {
      payload: sectorPayload,
      rules: sectorRules,
      override: sectorOverride,
    } = parseSectorConfigs(chosen)
    const expiresAtMs = computeEntitlementExpiryMs({
      ...campaignValidity(campaign),
      winEpochMs: nowMs,
    })

    const pdnConsentText = bot
      ? chatConsentText(appearance.botPhoneRequired)
      : Object.values(PDN_CONSENT).join('')
    // Only what the guest was shown and agreed to: no reminder consent is asked on the page.
    const policyBundleText = JSON.stringify({ pdnConsentText, ...legal })
    const policySha256 = sha256Hex(policyBundleText)
    // Store one immutable document bundle per edition, not one full copy per participant.
    sqlite
      .prepare('INSERT OR IGNORE INTO policy_editions(sha256,content_json) VALUES (?,?)')
      .run(policySha256, policyBundleText)

    const sqnsBookingUrl = buildSqnsBookingUrl(
      sectorOverride.sqnsUrl || result.sqnsBookingUrl || settings.default_sqns_booking_url,
      campaign.slug
    )

    const termsSnapshot: FrozenTermsSnapshot = {
      benefitKind:
        sectorPayload.benefitKind ??
        (chosen.prize_type === 'FREE_SERVICE_OR_GIFT' ? 'GIFT' : 'DISCOUNT'),
      valuationRub: sectorPayload.valuationRub ?? null,
      amountRub: sectorPayload.amountRub ?? null,
      percent: sectorPayload.percent ?? null,
      giftName: sectorPayload.giftName ?? null,
      mode: appearance.pageLayout,
      respun: !!hold?.respun,
      landing,
      revision: campaign.offer_revision,
      sectorId: chosen.id,
      shortLabel: chosen.short_label,
      serviceLine: sectorPayload.serviceLine || chosen.full_title,
      fullTitle: chosen.full_title,
      prizeType: chosen.prize_type,
      eligibleServices: sectorRules.eligibleServicesText || 'Процедуры клиники Re’Me',
      minCheckRub: sectorRules.minCheckRub ?? null,
      maxDiscountRub: sectorPayload.maxDiscountRub ?? null,
      organizerLegalLine: legal.organizerLegalLine,
      rulesSummaryText: legal.rulesSummaryText,
      patientEligibility: sectorRules.patientEligibility ?? legal.patientEligibility,
      minAge: sectorRules.minAge ?? legal.minAge,
      singleUse: legal.singleUse,
      nonStackable: legal.nonStackable,
      stackableWithLoyalty: legal.stackableWithLoyalty,
      giftChannel: bot?.channel ?? 'phone',
      phoneProvided: !!input.canonicalPhone,
      transferability:
        !input.canonicalPhone &&
        (sectorRules.transferability ?? legal.transferability) === 'PHONE_BOUND'
          ? 'CODE_BOUND'
          : (sectorRules.transferability ?? legal.transferability),
      event: inviteEvent(appearance),
      resultHeadline: sectorOverride.headline || result.resultHeadline,
      resultDescription: sectorOverride.description || result.resultDescription,
      resultImagePath: sectorOverride.imagePath ?? null,
      bookingLabel: sectorOverride.bookingLabel || undefined,
      sqnsBookingUrl,
      rulesUrl: legal.rulesUrl || '',
      rulesSha256: policySha256,
      originalExpiresAtMs: expiresAtMs,
      originalExpiresAtMsk: formatMskDateTimeRu(expiresAtMs),
    }

    const consentSnapshot = {
      pdnAccepted: true,
      consentSource: bot?.channel ?? 'web',
      documentRevision: campaign.offer_revision,
      marketingAccepted: false,
      pdnConsentText,
      pdnConsentUrl: legal.pdnConsentUrl,
      privacyPolicyUrl: legal.privacyPolicyUrl,
      policySha256,
      submittedAtMs: bot?.consentMs ?? nowMs,
      capturedAtMsk: formatMskDateTimeRu(bot?.consentMs ?? nowMs),
      clientIp: input.clientIp,
      userAgent: input.userAgent.slice(0, 400),
    }

    const attribution = {
      ...cleanAttribution(input.attribution),
      entryUrl: `/c/${campaign.slug}`,
      referrer: null,
      deviceType: input.attribution?.deviceType ?? null,
    }

    // 8. Persist Lead
    const leadId = randomUUID()
    const leadOpaqueId = `ld_${generateOpaqueToken(16)}`
    const customFieldsClean =
      input.customFields && Object.keys(input.customFields).length > 0
        ? JSON.stringify(input.customFields)
        : null

    sqlite
      .prepare(
        `INSERT INTO leads
           (id, opaque_id, campaign_id, canonical_phone, display_name, email, custom_fields_json, follow_up_status, attribution_json, consent_snapshot_json, marketing_consent, created_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?, ?, ?)`
      )
      .run(
        leadId,
        leadOpaqueId,
        campaign.id,
        input.canonicalPhone,
        input.displayName?.trim() || null,
        input.email?.trim() || null,
        customFieldsClean,
        JSON.stringify(attribution),
        JSON.stringify(consentSnapshot),
        0,
        nowMs
      )

    if (bot)
      sqlite
        .prepare(
          'INSERT INTO gift_deliveries(lead_id,account_hash,channel,recipient,next_ms) VALUES(?,?,?,?,?)'
        )
        .run(leadId, bot.accountHash, bot.channel, bot.recipient, nowMs)

    // 9. Persist Entitlement with unambiguous code uniqueness retry (A11, INV-3.2)
    const entitlementId = randomUUID()
    const opaqueLookupToken = generateOpaqueToken(18)
    const recoverySecret = bot
      ? null
      : hold
        ? heldRecoveryCredential(input.campaignSlug, input.token!)
        : recoveryCredential(entitlementId, input.idempotencyKey)
    const recoveryTokenHash = bot ? bot.recoveryHash : sha256Hex(recoverySecret!)
    const recoveryExpiresAtMs = Math.min(expiresAtMs, nowMs + MAX_RECOVERY_TTL_MS)

    const insertEntitlementStmt = sqlite.prepare(
      `INSERT INTO entitlements
         (id, lead_id, campaign_id, sector_id, idempotency_key_hash, idempotency_expires_at_ms, recovery_token_hash, recovery_expires_at_ms, opaque_lookup_token, code, code_mode, status, expires_at_ms, terms_snapshot_json, created_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ISSUED', ?, ?, ?)`
    )

    let issuedCode = ''
    if (chosen.code_mode === 'STATIC') {
      issuedCode = (chosen.static_code || '').trim().toUpperCase()
      if (!issuedCode || issuedCode.replace(/\s/g, '').startsWith('TEST')) {
        throw new Error('Invalid static code configuration')
      }
      insertEntitlementStmt.run(
        entitlementId,
        leadId,
        campaign.id,
        chosen.id,
        idempHash,
        nowMs + IDEMPOTENCY_WINDOW_MS,
        recoveryTokenHash,
        recoveryExpiresAtMs,
        opaqueLookupToken,
        issuedCode,
        'STATIC',
        expiresAtMs,
        JSON.stringify(termsSnapshot),
        nowMs
      )
    } else {
      let inserted = false
      const sharedCode = sqlite.prepare(
        `SELECT 1 FROM entitlements WHERE code_mode='STATIC' AND UPPER(code)=?
         UNION ALL SELECT 1 FROM campaign_sectors WHERE code_mode='STATIC' AND static_code=? LIMIT 1`
      )
      for (let attempt = 0; attempt < 10; attempt++) {
        issuedCode = generateUnambiguousCode(chosen.code_prefix)
        if (sharedCode.get(issuedCode, issuedCode)) continue
        try {
          insertEntitlementStmt.run(
            entitlementId,
            leadId,
            campaign.id,
            chosen.id,
            idempHash,
            nowMs + IDEMPOTENCY_WINDOW_MS,
            recoveryTokenHash,
            recoveryExpiresAtMs,
            opaqueLookupToken,
            issuedCode,
            'AUTO_GENERATED',
            expiresAtMs,
            JSON.stringify(termsSnapshot),
            nowMs
          )
          inserted = true
          break
        } catch (err: unknown) {
          const sqliteCode = (err as { code?: string })?.code
          if (sqliteCode === 'SQLITE_CONSTRAINT_UNIQUE') {
            continue
          }
          throw err
        }
      }
      if (!inserted) {
        throw new Error('Exhausted unique code generation attempts')
      }
    }

    if (input.journey)
      markJourney(sqlite, campaign, input.journey, nowMs, 'spin', leadId, {
        untracked: input.untracked,
        variant: input.variant,
      })
    // 10. Server-side wheel_lead_submit funnel event (A16)
    sqlite
      .prepare(
        `INSERT INTO campaign_events
           (campaign_id, event_type, device_type, created_at_ms)
         VALUES (?, 'wheel_lead_submit', ?, ?)`
      )
      .run(campaign.id, attribution.deviceType, nowMs)

    // 11. Transactional Telegram Outbox (PII-free by default per A6 / DEC-08)
    if (tgConfig.enabled && tgConfig.chatIds.length > 0) {
      enqueueTelegramDeliveries(sqlite, {
        eventType: 'LEAD_WON',
        chatIds: tgConfig.chatIds,
        leadId,
        campaignId: campaign.id,
        payloadText: formatLeadWonTelegramText({
          campaignName: campaign.name,
          prizeTitle: chosen.full_title,
          shortLabel: chosen.short_label,
          issuedAtMs: nowMs,
          leadOpaqueId,
          appOrigin,
        }),
        nowMs,
      })
    }

    // 12. Append-only AuditLog (IDs only — zero raw patient PII per A4 / INV-9.5)
    writeAuditLog(sqlite, {
      category: 'ENTITLEMENT',
      action: 'ISSUED',
      entityType: 'entitlement',
      entityId: entitlementId,
      diff: {
        campaignId: campaign.id,
        sectorId: chosen.id,
        codeMode: chosen.code_mode,
      },
      createdAtMs: nowMs,
    })

    const createdRow: DbEntitlementRow = {
      id: entitlementId,
      lead_id: leadId,
      campaign_id: campaign.id,
      sector_id: chosen.id,
      opaque_lookup_token: opaqueLookupToken,
      code: issuedCode,
      code_mode: chosen.code_mode,
      status: 'ISSUED',
      expires_at_ms: expiresAtMs,
      terms_snapshot_json: JSON.stringify(termsSnapshot),
      redeemed_at_ms: null,
      redeemed_by_user_id: null,
      redemption_note: null,
      voided_at_ms: null,
      voided_by_user_id: null,
      void_reason: null,
      created_at_ms: nowMs,
      lead_marketing_consent: 0,
    }

    return {
      ok: true,
      replayed: false,
      winningSectorId: chosen.id,
      landingOffsetRatio: landing,
      recoverySecret,
      recoveryMaxAgeSec: Math.max(1, Math.ceil((recoveryExpiresAtMs - nowMs) / 1000)),
      entitlement: buildEntitlementViewDTO(createdRow, nowMs),
      leadOpaqueId,
    }
  })

  try {
    return tx.immediate()
  } catch (err: unknown) {
    const sqliteCode = (err as { code?: string })?.code
    if (sqliteCode === 'SQLITE_CONSTRAINT_UNIQUE') {
      return {
        ok: false,
        statusCode: 409,
        code: 'ALREADY_PARTICIPATED',
        message:
          'Этот номер уже участвовал в акции. Просто назовите ваш номер телефона администратору Re’Me Clinic — подарок уже закреплён за вами.',
      }
    }
    if (isSqliteBusy(err)) return { ok: false, ...SERVICE_BUSY }
    throw err
  }
}
