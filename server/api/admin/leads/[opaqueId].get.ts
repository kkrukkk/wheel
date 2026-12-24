import { channelLabels } from '../../../../shared/domain/gift-delivery'
import { DEFAULT_PDN_CONSENT_URL, MARKETING_CONSENT } from '../../../../shared/constants/domain'
import type { LeadDetailDTO } from '../../../../shared/domain/lead-detail'
import { LEGAL_DOCUMENTS } from '../../../../shared/schemas/campaign'
import { getEffectiveEntitlementStatus } from '../../../../shared/domain/entitlement-state'
import { formatMskDateTimeRu } from '../../../../shared/domain/msk'
import { formatPhoneDisplay } from '../../../../shared/domain/phone'
import { getSqlite } from '../../../db/client'
import {
  frozenConditions,
  safeJsonParse,
  type DbEntitlementRow,
  type FrozenTermsSnapshot,
} from '../../../utils/campaign-mapper'
import { throwApiError } from '../../../utils/errors'
import { getConfiguredTelegramChatIds, telegramFailureHint } from '../../../utils/telegram-outbox'
import { getAppEnv } from '../../../utils/env'
import { requireStaff } from '../../../utils/staff-guard'

export default defineEventHandler(async (event) => {
  await requireStaff(event, { roles: ['admin_marketer'] })
  const opaqueId = getRouterParam(event, 'opaqueId')
  if (!opaqueId) {
    throwApiError(event, { statusCode: 404, code: 'LEAD_NOT_FOUND', message: 'Заявка не найдена.' })
  }

  const sqlite = getSqlite()
  const nowMs = Date.now()

  const row = sqlite
    .prepare(
      `SELECT
         l.id AS lead_id,
         l.opaque_id,
         l.campaign_id,
         c.name AS campaign_name,
         c.slug AS campaign_slug,
         c.status AS campaign_status,
         l.canonical_phone,
         l.display_name,
         l.email,
         l.custom_fields_json,
         l.follow_up_status,
         l.follow_up_note,
         l.attribution_json,
         l.consent_snapshot_json,
         l.marketing_consent,
         l.erased_at_ms,
         l.created_at_ms AS lead_created_at_ms,
         e.id AS entitlement_id,
         e.code,
         e.code_mode,
         e.status AS entitlement_status,
         e.expires_at_ms,
         e.terms_snapshot_json,
         e.redeemed_at_ms,
         ru.name AS redeemed_by_name,
         e.redemption_note,
         e.voided_at_ms,
         vu.name AS voided_by_name,
         e.void_reason
       FROM leads l
       JOIN entitlements e ON e.lead_id = l.id
       JOIN campaigns c ON c.id = l.campaign_id
       LEFT JOIN user ru ON ru.id = e.redeemed_by_user_id
       LEFT JOIN user vu ON vu.id = e.voided_by_user_id
       WHERE l.opaque_id = ?`
    )
    .get(opaqueId) as
    | {
        lead_id: string
        opaque_id: string
        campaign_id: string
        campaign_name: string
        campaign_slug: string
        campaign_status: string
        canonical_phone: string | null
        display_name: string | null
        email: string | null
        custom_fields_json: string | null
        follow_up_status: 'NEW' | 'CONTACTED' | 'BOOKED' | 'WON' | 'LOST'
        follow_up_note: string | null
        attribution_json: string
        consent_snapshot_json: string
        marketing_consent: number
        erased_at_ms: number | null
        lead_created_at_ms: number
        entitlement_id: string
        code: string
        code_mode: 'AUTO_GENERATED' | 'STATIC'
        entitlement_status: DbEntitlementRow['status']
        expires_at_ms: number
        terms_snapshot_json: string
        redeemed_at_ms: number | null
        redeemed_by_name: string | null
        redemption_note: string | null
        voided_at_ms: number | null
        voided_by_name: string | null
        void_reason: string | null
      }
    | undefined

  if (!row) {
    throwApiError(event, { statusCode: 404, code: 'LEAD_NOT_FOUND', message: 'Заявка не найдена.' })
  }

  const chat = getConfiguredTelegramChatIds(sqlite)
  const deliveries = sqlite
    .prepare(
      `SELECT id, event_type, chat_id, status, attempt_count, max_attempts, sent_at_ms, last_http_status, created_at_ms, updated_at_ms
       FROM telegram_deliveries
       WHERE lead_id = ?
       ORDER BY created_at_ms DESC`
    )
    .all(row.lead_id) as Array<{
    id: string
    event_type: string
    chat_id: string
    status: string
    attempt_count: number
    max_attempts: number
    sent_at_ms: number | null
    last_http_status: number | null
    created_at_ms: number
    updated_at_ms: number
  }>

  const auditRows = sqlite
    .prepare(
      `SELECT a.id, a.category, a.action, a.actor_role, a.reason, a.diff_json, a.created_at_ms, u.name AS actor_name
       FROM audit_logs a
       LEFT JOIN user u ON u.id = a.actor_user_id
       WHERE (a.entity_type = 'entitlement' AND a.entity_id = ?)
          OR (a.entity_type = 'lead' AND a.entity_id = ?)
       ORDER BY a.created_at_ms DESC
       LIMIT 50`
    )
    .all(row.entitlement_id, row.lead_id) as Array<{
    id: number
    category: string
    action: string
    actor_role: string | null
    reason: string | null
    diff_json: string | null
    created_at_ms: number
    actor_name: string | null
  }>

  const snap = safeJsonParse<Partial<FrozenTermsSnapshot>>(row.terms_snapshot_json, {})
  const attr = safeJsonParse<Record<string, string | null>>(row.attribution_json, {})
  const consent = safeJsonParse<Record<string, unknown>>(row.consent_snapshot_json, {})
  const reminderAllowed =
    Boolean(row.marketing_consent) && consent.marketingConsentText === MARKETING_CONSENT
  const custom = safeJsonParse<Record<string, string>>(row.custom_fields_json, {})
  const isErased = row.erased_at_ms !== null
  const edition =
    typeof consent.policySha256 === 'string'
      ? (sqlite
          .prepare('SELECT content_json FROM policy_editions WHERE sha256=?')
          .pluck()
          .get(consent.policySha256) as string | undefined)
      : undefined
  const documents = safeJsonParse<Record<string, string>>(edition, {})

  return {
    lead: {
      leadId: row.lead_id,
      opaqueId: row.opaque_id,
      entitlementId: row.entitlement_id,
      campaignId: row.campaign_id,
      campaignName: row.campaign_name,
      campaignSlug: row.campaign_slug,
      campaignStatus: row.campaign_status,
      customerName: isErased ? '[Удалено по 152-ФЗ]' : row.display_name || '',
      canonicalPhone: row.canonical_phone || '',
      phoneFormatted: row.canonical_phone
        ? formatPhoneDisplay(row.canonical_phone)
        : !isErased && snap.giftChannel
          ? channelLabels[snap.giftChannel] + ' · без номера'
          : '—',
      giftChannel: isErased ? null : (snap.giftChannel ?? 'phone'),
      email: row.email || '',
      messenger: custom.messenger || '',
      visitType: custom.visit_type || custom.visitType || '',
      prizeNominal: snap.shortLabel || 'Подарок',
      prizeTitle: snap.fullTitle || 'Подарочный сертификат',
      event: snap.event ?? null,
      ...frozenConditions(snap),
      code: row.code,
      codeMode: row.code_mode,
      status: getEffectiveEntitlementStatus(row.entitlement_status, row.expires_at_ms, nowMs),
      followUpStatus: row.follow_up_status,
      staffNote: row.follow_up_note || '',
      issuedAtMsk: formatMskDateTimeRu(row.lead_created_at_ms),
      expiresAtMs: row.expires_at_ms,
      expiresAtMsk: formatMskDateTimeRu(row.expires_at_ms),
      originalExpiresAtMsk: snap.originalExpiresAtMsk || formatMskDateTimeRu(row.expires_at_ms),
      redeemedAtMsk: row.redeemed_at_ms ? formatMskDateTimeRu(row.redeemed_at_ms) : null,
      redeemedBy: row.redeemed_by_name || null,
      redemptionNote: row.redemption_note || null,
      voidedAtMsk: row.voided_at_ms ? formatMskDateTimeRu(row.voided_at_ms) : null,
      voidedBy: row.voided_by_name || null,
      voidReason: row.void_reason || null,
      isErased,
      telegramConfigured:
        Boolean(getAppEnv().TELEGRAM_BOT_TOKEN) && chat.enabled && chat.chatIds.length > 0,
      erasedAtMsk: row.erased_at_ms ? formatMskDateTimeRu(row.erased_at_ms) : null,
      attribution: {
        utmSource: attr.utmSource || 'Не указан',
        utmMedium: attr.utmMedium || '—',
        utmCampaign: attr.utmCampaign || '—',
        entryUrl: attr.entryUrl || '—',
        deviceType: attr.deviceType || 'unknown',
      },
      consentSnapshot: {
        documents: LEGAL_DOCUMENTS.flatMap(({ label, text, url }) =>
          documents[url] && documents[text] ? [{ label, content: documents[text] }] : []
        ),
        consentSource:
          consent.consentSource === 'telegram' ||
          consent.consentSource === 'max' ||
          consent.consentSource === 'web'
            ? consent.consentSource
            : undefined,
        pdnAccepted: Boolean(consent.pdnAccepted),
        marketingAccepted: reminderAllowed,
        pdnConsentText: typeof consent.pdnConsentText === 'string' ? consent.pdnConsentText : '',
        marketingConsentText:
          typeof consent.marketingConsentText === 'string' ? consent.marketingConsentText : '',
        // Given or withdrawn later, on the certificate: when, so the proof shows the right moment.
        marketingChangedAtMsk:
          typeof consent.marketingConsentAtMs === 'number' && reminderAllowed
            ? formatMskDateTimeRu(consent.marketingConsentAtMs)
            : typeof consent.marketingWithdrawnAtMs === 'number'
              ? formatMskDateTimeRu(consent.marketingWithdrawnAtMs)
              : null,
        pdnConsentUrl: String(consent.pdnConsentUrl || DEFAULT_PDN_CONSENT_URL),
        privacyPolicyUrl: String(
          consent.privacyPolicyUrl || 'https://reme-clinic.ru/privacy-policy'
        ),
        // Only certificates issued while the page asked for reminders carry this link.
        advertisingConsentUrl:
          typeof consent.advertisingConsentUrl === 'string' ? consent.advertisingConsentUrl : '',
        policySha256: String(consent.policySha256 || '—'),
        capturedAtMsk: String(consent.capturedAtMsk || formatMskDateTimeRu(row.lead_created_at_ms)),
        ipAddress: isErased ? '—' : String(consent.clientIp || '—'),
        userAgent: isErased ? '[Удалено по 152-ФЗ]' : String(consent.userAgent || '—'),
      },
      deliveries: deliveries.map((d) => ({
        id: d.id,
        eventType: d.event_type,
        chatId: d.chat_id,
        status: d.status,
        attemptCount: d.attempt_count,
        maxAttempts: d.max_attempts,
        sentAtMsk: d.sent_at_ms ? formatMskDateTimeRu(d.sent_at_ms) : null,
        updatedAtMsk: formatMskDateTimeRu(d.updated_at_ms),
        lastError: d.status === 'FAILED' ? telegramFailureHint(d.last_http_status) : null,
      })),
      audit: auditRows.map((a) => ({
        id: a.id,
        category: a.category,
        action: a.action,
        actorName: a.actor_name || 'Система',
        actorRole: a.actor_role || 'system',
        reason: a.reason,
        diff: safeJsonParse(a.diff_json, null),
        timestampMsk: formatMskDateTimeRu(a.created_at_ms),
      })),
    } satisfies LeadDetailDTO,
  }
})
