import { enabledBots } from '../../shared/domain/gift-delivery'
import { giftBot } from './gift-bot-config'
import { heldRecoveryCredential } from './recovery'
import { randomInt } from 'node:crypto'
import type { LayoutVariant } from './layout-comparison'
import { PRIZE_HOLD_MS } from '../../shared/constants/domain'
import { completeAnswers, suitableGift } from '../../shared/domain/quiz'
import { journeyHash, markJourney } from './journeys'
import type { HeldPrize, PrizeLanding, PrizeSelection } from '../../shared/schemas/public'
import type { SqliteClient } from '../db/client'
import {
  campaignEndMs,
  campaignRetentionDays,
  getClinicSettingsRow,
  issuanceWindow,
  parseCampaignConfigs,
  parseSectorConfigs,
  validActivePrizes,
  type DbCampaignRow,
  type DbSectorRow,
} from './campaign-mapper'
import { generateOpaqueToken, generateSafeLandingRatio, sha256Hex } from './crypto'

export const holdCookie = (slug: string) => `reme_hold_${sha256Hex(slug).slice(0, 20)}`
/** A copy of the reservation token claimed in a messenger. It recovers only a chat-issued gift. */
export const chatCookie = (slug: string) => `reme_chat_${sha256Hex(slug).slice(0, 20)}`
interface Hold {
  token_hash: string
  sector_id: string
  landing: number
  first_sector_id: string | null
  first_landing: number | null
  expires_ms: number
  respun: number
  contact_tag: string | null
}
type Action = 'draw' | 'respin' | 'restore'
function firstPrize(hold: Hold): PrizeLanding | undefined {
  if (hold.first_sector_id === null || hold.first_landing === null) return
  return { winningSectorId: hold.first_sector_id, landingOffsetRatio: hold.first_landing }
}

/** Both channels must accept exactly the prizes shown in this version of the reservation. */
export function selectedLanding(hold: Hold, selection: PrizeSelection | undefined) {
  if (!selection || !!hold.respun !== selection.respun) return
  if (selection.sectorId === hold.sector_id)
    return { winningSectorId: hold.sector_id, landingOffsetRatio: hold.landing }
  if (selection.sectorId === hold.first_sector_id) return firstPrize(hold)
}

export function readHold(
  db: SqliteClient,
  c: DbCampaignRow,
  token: string | undefined,
  now: number
) {
  if (!token) return
  return readHoldByHash(db, c, sha256Hex(token), now)
}
export function readHoldByHash(db: SqliteClient, c: DbCampaignRow, hash: string, now: number) {
  return db
    .prepare(
      'SELECT * FROM spin_holds WHERE token_hash=? AND campaign_id=? AND revision=? AND expires_ms>?'
    )
    .get(hash, c.id, c.offer_revision, now) as Hold | undefined
}
/** Reservations can empty the draw pool temporarily while physical stock is still available. */
export function hasAvailableStock(db: SqliteClient, campaignId: string) {
  return !!db
    .prepare(
      `SELECT 1 FROM campaign_sectors WHERE campaign_id=? AND status='ACTIVE' AND weight>0
     AND (stock_cap IS NULL OR issued_count<stock_cap) LIMIT 1`
    )
    .get(campaignId)
}

export function drawPool(db: SqliteClient, c: DbCampaignRow, now: number, own = '') {
  return db
    .prepare(
      `SELECT s.* FROM campaign_sectors s
       WHERE s.campaign_id=? AND s.status='ACTIVE' AND s.weight>0
         AND (s.stock_cap IS NULL OR s.issued_count + (
           SELECT count(*) FROM spin_holds h
           WHERE h.campaign_id=s.campaign_id AND (h.sector_id=s.id OR h.first_sector_id=s.id)
             AND h.expires_ms>? AND h.revision=? AND h.token_hash<>?
         ) < s.stock_cap)
       ORDER BY s.display_order`
    )
    .all(c.id, now, c.offer_revision, own) as DbSectorRow[]
}
export function drawSector(pool: DbSectorRow[]) {
  let ticket = randomInt(pool.reduce((n, s) => n + s.weight, 0))
  for (const s of pool) {
    ticket -= s.weight
    if (ticket < 0) return s
  }
  throw new Error('Invalid prize allocation')
}
export const contactTag = (token: string, phone: string) => sha256Hex(token + '|' + phone)
export function phoneBlocked(db: SqliteClient, c: DbCampaignRow, phone: string, now: number) {
  const since =
    c.cooldown_mode === 'CLINIC_COOLDOWN_DAYS' && c.cooldown_days
      ? now - c.cooldown_days * 86400000
      : null
  return !!db
    .prepare(
      // A place at an event is not a gift received: it starts no pause for the other campaigns.
      `SELECT 1 FROM leads l WHERE l.canonical_phone=? AND (l.campaign_id=? OR (l.created_at_ms>=?
        AND NOT EXISTS (SELECT 1 FROM entitlements e WHERE e.lead_id=l.id
          AND CASE WHEN json_valid(e.terms_snapshot_json)
            THEN json_extract(e.terms_snapshot_json,'$.event.date') END IS NOT NULL))) LIMIT 1`
    )
    .get(phone, c.id, since)
}
type AttemptResult =
  { ok: true; token: string; prize: HeldPrize } | { ok: false; code: string; message: string }
export function holdPrize(
  db: SqliteClient,
  input: {
    slug: string
    action: Action
    variant?: LayoutVariant
    revision: number
    token?: string
    pendingToken?: string
    phone?: string
    journey?: string
    untracked?: boolean
    /** «Подбор»: the guest's answers. Read once here, never stored and never logged. */
    answers?: string[]
  },
  nowMs?: number
): AttemptResult {
  return db
    .transaction((): AttemptResult => {
      const now = nowMs ?? Date.now()
      const c = db.prepare('SELECT * FROM campaigns WHERE slug=?').get(input.slug) as
        DbCampaignRow | undefined
      if (!c || c.status === 'DRAFT' || c.offer_revision !== input.revision)
        return {
          ok: false,
          code: 'OFFER_CHANGED',
          message: 'Условия изменились. Обновите страницу.',
        }
      const endsAtMs = campaignEndMs(c)
      const schedule = issuanceWindow(c, now)
      if (c.status === 'ENDED' || schedule === 'ended')
        return {
          ok: false,
          code: 'CAMPAIGN_ENDED',
          message: 'Акция уже завершена. Выдача сертификатов остановлена.',
        }
      if (c.status === 'PAUSED')
        return {
          ok: false,
          code: 'CAMPAIGN_PAUSED',
          message: 'Акция временно приостановлена. Попробуйте чуть позже.',
        }
      if (schedule === 'prestart')
        return { ok: false, code: 'CAMPAIGN_NOT_STARTED', message: 'Акция ещё не началась.' }
      const { valid, appearance } = parseCampaignConfigs(c, input.variant)
      if (
        !valid ||
        (appearance.giftMethod === 'messengers' &&
          !enabledBots(appearance.giftMethod).some((channel) => giftBot(channel))) ||
        !validActivePrizes(db, c.id) ||
        campaignRetentionDays(c, now) > getClinicSettingsRow(db).data_retention_days
      )
        return {
          ok: false,
          code: 'CAMPAIGN_PAUSED',
          message: 'Акция временно приостановлена. Попробуйте чуть позже.',
        }
      if (appearance.compareLayouts && !input.variant)
        return {
          ok: false,
          code: 'OFFER_CHANGED',
          message: 'Условия изменились. Обновите страницу.',
        }
      const needsPhone = appearance.pageLayout === 'form_first'
      const old = readHold(db, c, input.token, now)
      if (!old && input.action !== 'draw')
        return { ok: false, code: 'HOLD_EXPIRED', message: 'Срок брони истёк. Попробуйте снова.' }
      if (
        (needsPhone && !appearance.allowRespin) ||
        (input.action === 'respin' && !appearance.allowRespin)
      )
        return { ok: false, code: 'MODE_INVALID', message: 'Этот режим недоступен.' }
      if (needsPhone && input.action === 'draw') {
        if (!input.phone || (old && old.contact_tag !== contactTag(input.token!, input.phone)))
          return { ok: false, code: 'PHONE_REQUIRED', message: 'Укажите исходный номер телефона.' }
      }
      // A phone given with the draw (always in form_first; a spin_first page on a wide screen
      // shows the form first) is checked before anything is reserved, not after the spin.
      if (input.action === 'draw' && input.phone && phoneBlocked(db, c, input.phone, now)) {
        if (old?.contact_tag)
          db.prepare('DELETE FROM spin_holds WHERE token_hash=?').run(old.token_hash)
        return {
          ok: false,
          code: 'ALREADY_PARTICIPATED',
          message: 'Этот номер уже участвовал в акции.',
        }
      }
      if (
        !old &&
        input.pendingToken &&
        db
          .prepare('SELECT 1 FROM entitlements WHERE campaign_id=? AND recovery_token_hash=?')
          .get(c.id, sha256Hex(heldRecoveryCredential(input.slug, input.pendingToken)))
      )
        return {
          ok: false,
          code: 'ALREADY_PARTICIPATED',
          message: 'Подарок уже выдан. Обновите страницу, чтобы открыть сертификат.',
        }
      const token = old ? input.token! : (input.pendingToken ?? generateOpaqueToken(32))
      // Holds use an exclusive upper bound, while the last campaign millisecond is inclusive.
      const expiresAtMs = Math.min(
        old?.expires_ms ?? now + PRIZE_HOLD_MS,
        endsAtMs === null ? Infinity : endsAtMs + 1
      )
      const repeat = input.action === 'respin'
      const pool = drawPool(db, c, now, old?.token_hash)
      const candidates = old ? pool.filter((s) => s.id !== old.sector_id) : pool
      // A concurrent reservation can take the last alternative after the choice was shown.
      // Keep the original hold, landing, deadline and unused attempt in that case.
      if (old && (!repeat || old.respun || !candidates.length)) {
        return {
          ok: true,
          token,
          prize: {
            winningSectorId: old.sector_id,
            landingOffsetRatio: old.landing,
            firstPrize: firstPrize(old),
            respun: !!old.respun,
            expiresAtMs,
            canRespin: appearance.allowRespin && !old.respun && candidates.length > 0,
          },
        }
      }
      db.prepare('DELETE FROM spin_holds WHERE expires_ms<=?').run(now)
      // Two taps can race the first Set-Cookie. The tab ID deduplicates them but never
      // authorizes reading a prize or replacing a reservation without its HttpOnly cookie.
      const attemptHash = input.journey ? journeyHash(c, input.journey) : null
      if (
        !old &&
        attemptHash &&
        db.prepare('SELECT 1 FROM spin_holds WHERE attempt_hash=?').get(attemptHash)
      )
        return {
          ok: false,
          code: 'COOKIE_REQUIRED',
          message:
            'Связь прервалась или cookie недоступны. Повторите через 5 минут в браузере с разрешёнными cookie.',
        }
      if (!candidates.length) {
        if (!hasAvailableStock(db, c.id))
          return { ok: false, code: 'CAMPAIGN_EXHAUSTED', message: 'Все подарки уже разобрали.' }
        return {
          ok: false,
          code: 'BUSY',
          message: 'Подарки временно забронированы. Попробуйте через несколько минут.',
        }
      }
      let chosen: DbSectorRow
      if (appearance.mechanic === 'quiz') {
        if (!completeAnswers(appearance.quiz, input.answers))
          return {
            ok: false,
            code: 'VALIDATION_ERROR',
            message: 'Ответьте на все вопросы, чтобы мы подобрали подарок.',
          }
        chosen = suitableGift(
          candidates.map((row) => ({ row, ...parseSectorConfigs(row).rules })),
          input.answers
        )!.row
      } else chosen = drawSector(candidates)
      const landing = generateSafeLandingRatio()
      if (old) {
        db.prepare('DELETE FROM gift_links WHERE hold_hash=?').run(old.token_hash)
        db.prepare(
          `UPDATE spin_holds SET first_sector_id=sector_id, first_landing=landing,
             sector_id=?, landing=?, respun=1 WHERE token_hash=? AND respun=0`
        ).run(chosen.id, landing, old.token_hash)
      } else {
        db.prepare(
          'INSERT INTO spin_holds(token_hash,campaign_id,revision,sector_id,landing,expires_ms,contact_tag,attempt_hash) VALUES(?,?,?,?,?,?,?,?)'
        ).run(
          sha256Hex(token),
          c.id,
          c.offer_revision,
          chosen.id,
          landing,
          expiresAtMs,
          needsPhone ? contactTag(token, input.phone!) : null,
          attemptHash
        )
      }
      if (input.journey)
        markJourney(db, c, input.journey, now, repeat ? 'respin' : 'spin', undefined, {
          untracked: input.untracked,
          variant: input.variant,
        })
      return {
        ok: true,
        token,
        prize: {
          winningSectorId: chosen.id,
          landingOffsetRatio: landing,
          firstPrize: old
            ? { winningSectorId: old.sector_id, landingOffsetRatio: old.landing }
            : undefined,
          respun: repeat,
          expiresAtMs,
          canRespin: appearance.allowRespin && !repeat && candidates.length > 1,
        },
      }
    })
    .immediate()
}
