import { channelLabels } from '../../shared/domain/gift-delivery'
import type { LeadListItemDTO } from '../../shared/schemas/admin'
import { z } from 'zod'
import { FOLLOW_UP_STATUSES } from '../../shared/constants/domain'
import type { SqliteClient } from '../db/client'
import { getEffectiveEntitlementStatus } from '../../shared/domain/entitlement-state'
import {
  formatMskDateTimeRu,
  mskDateEndInclusiveMs,
  mskDateStartMs,
  parseRuOrIsoDateToYmd,
} from '../../shared/domain/msk'
import { extractLookupPhoneDigits, formatPhoneDisplay } from '../../shared/domain/phone'
import { safeJsonParse, type DbEntitlementRow, type FrozenTermsSnapshot } from './campaign-mapper'

// Search matches the prize itself (its label and title), not the whole frozen terms: those carry
// shared words like «Консультация» in every certificate's eligible services.
const PRIZE_TEXT = `ulower(COALESCE(json_extract(e.terms_snapshot_json, '$.shortLabel'), '') || ' ' || COALESCE(json_extract(e.terms_snapshot_json, '$.fullTitle'), '') || ' ' || COALESCE(json_extract(e.terms_snapshot_json, '$.serviceLine'), ''))`

export const leadFilters = z
  .strictObject({
    search: z.string().trim().max(150).optional(),
    campaignId: z.string().max(100).optional(),
    status: z.enum(['ALL', 'ISSUED', 'EXPIRED', 'REDEEMED', 'VOIDED']).optional(),
    followUpStatus: z.enum(['ALL', ...FOLLOW_UP_STATUSES]).optional(),
    tgFailed: z.literal('1').optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(500).default(20),
  })
  .refine(
    ({ from, to }) => !from || !to || from <= to,
    'Проверьте даты начала и окончания периода.'
  )
  .transform(({ tgFailed, from, to, ...q }) => ({
    ...q,
    onlyTelegramFailed: tgFailed === '1',
    fromDate: from,
    toDate: to,
  }))

export type LeadQueryFilters = Partial<z.output<typeof leadFilters>>

interface LeadJoinedRow {
  lead_id: string
  opaque_id: string
  campaign_id: string
  campaign_name: string
  campaign_slug: string
  canonical_phone: string | null
  display_name: string | null
  email: string | null
  custom_fields_json: string | null
  follow_up_status: 'NEW' | 'CONTACTED' | 'BOOKED' | 'WON' | 'LOST'
  follow_up_note: string | null
  attribution_json: string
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
  void_reason: string | null
  tg_status: string | null
}

const failedNotification = `l.erased_at_ms IS NULL AND EXISTS (
  SELECT 1 FROM telegram_deliveries td WHERE td.lead_id = l.id AND td.status = 'FAILED'
)`

function leadSelection(filters: LeadQueryFilters) {
  const nowMs = Date.now()
  const where: string[] = ['1 = 1']
  const params: unknown[] = []

  if (filters.campaignId && filters.campaignId !== 'ALL') {
    where.push('l.campaign_id = ?')
    params.push(filters.campaignId)
  }

  if (filters.followUpStatus && filters.followUpStatus !== 'ALL') {
    where.push('l.follow_up_status = ?')
    params.push(filters.followUpStatus)
  }

  if (filters.status && filters.status !== 'ALL') {
    if (filters.status === 'EXPIRED') {
      where.push("e.status = 'ISSUED' AND e.expires_at_ms < ?")
      params.push(nowMs)
    } else if (filters.status === 'ISSUED') {
      where.push("e.status = 'ISSUED' AND e.expires_at_ms >= ?")
      params.push(nowMs)
    } else if (filters.status === 'REDEEMED' || filters.status === 'VOIDED') {
      where.push('e.status = ?')
      params.push(filters.status)
    }
  }

  if (filters.onlyTelegramFailed) where.push(failedNotification)

  const fromYmd = parseRuOrIsoDateToYmd(filters.fromDate)
  if (fromYmd) {
    where.push('l.created_at_ms >= ?')
    params.push(mskDateStartMs(fromYmd))
  }
  const toYmd = parseRuOrIsoDateToYmd(filters.toDate)
  if (toYmd) {
    where.push('l.created_at_ms <= ?')
    params.push(mskDateEndInclusiveMs(toYmd))
  }

  const rawSearch = (filters.search || '').trim()
  if (rawSearch) {
    const keyword = rawSearch.toLocaleLowerCase('ru-RU')
    const digits = extractLookupPhoneDigits(rawSearch)
    const includePhone = digits.length >= 3
    where.push(
      `(instr(ulower(COALESCE(l.display_name, '')), ?) > 0 OR instr(ulower(e.code), ?) > 0
        OR instr(${PRIZE_TEXT}, ?) > 0${includePhone ? ' OR instr(l.canonical_phone, ?) > 0' : ''})`
    )
    params.push(keyword, keyword, keyword)
    if (includePhone) params.push(digits)
  }

  return { whereSql: where.join(' AND '), params, nowMs }
}

export function queryLeads(sqlite: SqliteClient, filters: LeadQueryFilters) {
  const selection = leadSelection(filters)
  const { whereSql, params } = selection

  const countRow = sqlite
    .prepare(
      `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE ${failedNotification}) AS failed
       FROM leads l
       JOIN entitlements e ON e.lead_id = l.id
       WHERE ${whereSql}`
    )
    .get(...params) as { total: number; failed: number }

  const pageSize = Math.min(5000, Math.max(1, filters.pageSize ?? 20))
  const page = Math.max(1, filters.page ?? 1)
  return {
    items: Array.from(readLeads(sqlite, selection, pageSize, (page - 1) * pageSize)),
    total: countRow.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(countRow.total / pageSize)),
    failedTelegramCount: countRow.failed,
  }
}

// One SQLite statement gives the entire export one snapshot. No counts or repeated OFFSET scans.
export function leadsForExport(sqlite: SqliteClient, filters: LeadQueryFilters) {
  return readLeads(sqlite, leadSelection(filters), -1, 0)
}

function* readLeads(
  sqlite: SqliteClient,
  { whereSql, params, nowMs }: ReturnType<typeof leadSelection>,
  pageSize: number,
  offset: number
): Generator<LeadListItemDTO> {
  const rows = sqlite
    .prepare(
      `SELECT
         l.id AS lead_id,
         l.opaque_id,
         l.campaign_id,
         c.name AS campaign_name,
         c.slug AS campaign_slug,
         l.canonical_phone,
         l.display_name,
         l.email,
         l.custom_fields_json,
         l.follow_up_status,
         l.follow_up_note,
         l.attribution_json,
         l.erased_at_ms,
         l.created_at_ms AS lead_created_at_ms,
         e.id AS entitlement_id,
         e.code,
         e.code_mode,
         e.status AS entitlement_status,
         e.expires_at_ms,
         e.terms_snapshot_json,
         e.redeemed_at_ms,
         u.name AS redeemed_by_name,
         e.redemption_note,
         e.void_reason,
         (SELECT td.status FROM telegram_deliveries td WHERE td.lead_id = l.id ORDER BY CASE td.status WHEN 'FAILED' THEN 0 WHEN 'PENDING' THEN 1 WHEN 'SENT' THEN 2 ELSE 3 END, td.updated_at_ms DESC LIMIT 1) AS tg_status
       FROM leads l
       JOIN entitlements e ON e.lead_id = l.id
       JOIN campaigns c ON c.id = l.campaign_id
       LEFT JOIN user u ON u.id = e.redeemed_by_user_id
       WHERE ${whereSql}
       ORDER BY l.created_at_ms DESC,l.id
       LIMIT ? OFFSET ?`
    )
    .iterate(...params, pageSize, offset) as Iterable<LeadJoinedRow>

  for (const r of rows) {
    const snap = safeJsonParse<Partial<FrozenTermsSnapshot>>(r.terms_snapshot_json, {})
    const attr = safeJsonParse<Record<string, string | null>>(r.attribution_json, {})
    const custom = safeJsonParse<Record<string, string>>(r.custom_fields_json, {})
    const isErased = r.erased_at_ms !== null
    yield {
      leadId: r.lead_id,
      opaqueId: r.opaque_id,
      entitlementId: r.entitlement_id,
      campaignId: r.campaign_id,
      campaignName: r.campaign_name,
      campaignSlug: r.campaign_slug,
      customerName: isErased ? '[Удалено по 152-ФЗ]' : r.display_name || '',
      canonicalPhone: r.canonical_phone || '',
      phoneFormatted: r.canonical_phone
        ? formatPhoneDisplay(r.canonical_phone)
        : !isErased && snap.giftChannel
          ? channelLabels[snap.giftChannel] + ' · без номера'
          : '—',
      giftChannel: isErased ? null : (snap.giftChannel ?? 'phone'),
      email: r.email || '',
      messenger: custom.messenger || '',
      prizeNominal: snap.shortLabel || 'Подарок',
      benefitKind:
        snap.benefitKind ?? (snap.prizeType === 'FREE_SERVICE_OR_GIFT' ? 'GIFT' : 'DISCOUNT'),
      valuationRub: snap.valuationRub ?? null,
      prizeTitle: snap.fullTitle || 'Сертификат Re’Me',
      eligibleServices: snap.eligibleServices || '',
      minCheckRub: snap.minCheckRub ?? null,
      code: r.code,
      codeMode: r.code_mode,
      status: getEffectiveEntitlementStatus(r.entitlement_status, r.expires_at_ms, nowMs),
      followUpStatus: r.follow_up_status,
      staffNote: r.follow_up_note || '',
      issuedAtMsk: formatMskDateTimeRu(r.lead_created_at_ms),
      expiresAtMsk: formatMskDateTimeRu(r.expires_at_ms),
      redeemedAtMsk: r.redeemed_at_ms ? formatMskDateTimeRu(r.redeemed_at_ms) : null,
      redeemedBy: r.redeemed_by_name || null,
      voidReason: r.void_reason || null,
      telegramStatus: (r.tg_status as LeadListItemDTO['telegramStatus']) || 'NONE',
      utmSource: attr.utmSource || 'Не указан',
      utmMedium: attr.utmMedium || '',
      utmCampaign: attr.utmCampaign || '',
      deviceType: attr.deviceType || 'unknown',
      isErased,
    }
  }
}
