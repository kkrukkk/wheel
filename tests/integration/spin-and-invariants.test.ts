import { exportLeads } from '../../server/utils/leads-export'
import { markJourney } from '../../server/utils/journeys'
import { readCohorts } from '../../server/utils/cohorts'
import { listAdminCampaigns } from '../../server/utils/campaign-list'
import { readAnalyticsOverview } from '../../server/utils/analytics-overview'
import { randomUUID } from 'node:crypto'
import { sha256Hex, generateSafeLandingRatio } from '../../server/utils/crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTestDb, seedActiveCampaign } from './campaign-fixture'
import {
  buildPublicCampaignDTO,
  getClinicSettingsRow,
  type DbCampaignRow,
  type DbSectorRow,
} from '../../server/utils/campaign-mapper'
import {
  applyCampaignPayloadLive,
  loadAdminCampaignDetail,
} from '../../server/utils/campaign-service'
import {
  eraseLeadsPiiAtomic,
  extendEntitlementAtomic,
  redeemEntitlementAtomic,
  unredeemEntitlementAtomic,
  voidEntitlementAtomic,
} from '../../server/utils/entitlement-service'
import { writeAuditLog } from '../../server/utils/audit'
import { queryLeads } from '../../server/utils/leads-query'
import { withdrawReminderConsent } from '../../server/utils/reminder-consent'
import { runRetentionBatch } from '../../server/utils/retention'
import { holdPrize, drawPool, drawSector } from '../../server/utils/spin-holds'
import { executeAtomicSpin } from '../../server/utils/spin-engine'
import {
  enqueueTelegramDeliveries,
  isSendingLeadNotification,
  processPendingTelegramDeliveries,
} from '../../server/utils/telegram-outbox'
import { mskDateEndInclusiveMs, mskDateStartMs } from '../../shared/domain/msk'
import { VISIT_WINDOW_MS } from '../../shared/domain/analytics'

let tempDir = ''

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'reme-wheel-inv-'))
})

afterEach(() => {
  if (tempDir) {
    rmSync(tempDir, { recursive: true, force: true })
    tempDir = ''
  }
})

const setupTestDb = () => createTestDb(join(tempDir, 'test.db'))

describe('Core Prize Integrity, Transactional & 152-FZ Invariants (AT-01..AT-15, A1..A16)', () => {
  it('AT-02: distributes 10,000 server draws by weight and lands inside the safe band', () => {
    const h = setupTestDb()
    try {
      const weights = [50, 30, 15, 5]
      seedActiveCampaign(h, {
        sectors: weights.map((weight) => ({
          id: String(weight),
          shortLabel: String(weight),
          weight,
          stockCap: null,
        })),
      })
      const db = h.sqlite
      const pool = drawPool(
        db,
        db.prepare('SELECT * FROM campaigns').get() as DbCampaignRow,
        Date.now()
      )
      const draws = 10_000
      const counts = new Map<number, number>()
      let min = 1,
        max = 0
      for (let i = 0; i < draws; i++) {
        const { weight } = drawSector(pool)
        counts.set(weight, (counts.get(weight) ?? 0) + 1)
        const ratio = generateSafeLandingRatio()
        min = Math.min(min, ratio)
        max = Math.max(max, ratio)
      }
      expect(min).toBeGreaterThanOrEqual(0.2)
      expect(max).toBeLessThanOrEqual(0.8)
      for (const weight of weights) {
        const p = weight / 100
        // Seven standard deviations avoid a flaky threshold for the smallest prize.
        expect(Math.abs((counts.get(weight) ?? 0) - p * draws)).toBeLessThan(
          7 * Math.sqrt(draws * p * (1 - p))
        )
      }
    } finally {
      h.sqlite.close()
    }
  })
  it('releases a blocked phone reservation and attributes later clicks to the original issue', () => {
    const h = setupTestDb()
    const db = h.sqlite
    try {
      seedActiveCampaign(h)
      db.exec(
        `UPDATE campaigns SET appearance_config_json='{"pageLayout":"form_first","allowRespin":true}'`
      )
      const c = db.prepare('SELECT * FROM campaigns').get() as DbCampaignRow
      const phone = '+79000000033'
      const reserve = (journey: string) => {
        const hold = holdPrize(db, { slug: c.slug, phone, journey, revision: 1, action: 'draw' })
        if (!hold.ok) throw Error(hold.message)
        return {
          campaignSlug: c.slug,
          canonicalPhone: phone,
          journey,
          token: hold.token,
          idempotencyKey: randomUUID(),
          selection: { sectorId: hold.prize.winningSectorId, respun: false },
          pdnConsent: true as const,
          clientIp: '127.0.0.1',
          userAgent: 'test',
        }
      }
      const first = reserve(randomUUID())
      const second = reserve(randomUUID())
      const issued = executeAtomicSpin(db, first)
      if (!issued.ok || !issued.recoverySecret) throw Error('Missing certificate')
      expect(executeAtomicSpin(db, second)).toMatchObject({
        ok: false,
        code: 'ALREADY_PARTICIPATED',
      })
      expect(db.prepare('SELECT count(*) FROM spin_holds').pluck().get()).toBe(0)
      expect(
        holdPrize(db, {
          slug: c.slug,
          action: 'draw',
          phone: '+79000000034',
          revision: 1,
          journey: second.journey,
          token: second.token,
        }).ok
      ).toBe(true)
      const clicked = Date.now() + 31 * 60000
      const next = { ...c, offer_revision: 2 }
      const click = (hash: string, now: number) =>
        markJourney(db, next, randomUUID(), now, 'click', undefined, { recoveryHash: hash })
      const recorded = db
        .prepare('SELECT clicked_ms FROM journeys WHERE lead_id IS NOT NULL')
        .pluck()
      click('unknown', clicked - 1)
      expect(recorded.get()).toBeNull()
      click(sha256Hex(issued.recoverySecret), clicked)
      click(sha256Hex(issued.recoverySecret), clicked + 1)
      expect(recorded.get()).toBe(clicked)
    } finally {
      db.close()
    }
  })

  it('does not issue or reserve against a damaged published configuration', () => {
    const h = setupTestDb()
    const db = h.sqlite
    try {
      seedActiveCampaign(h)
      const settings = getClinicSettingsRow(db)
      const checkPaused = () => {
        const sectors = db.prepare('SELECT * FROM campaign_sectors').all() as DbSectorRow[]
        const c = db.prepare('SELECT * FROM campaigns').get() as DbCampaignRow
        expect(JSON.stringify(buildPublicCampaignDTO(c, sectors, settings))).not.toContain(
          'internal-only'
        )
        expect(listAdminCampaigns(db).campaigns[0]?.id).toBe(c.id)
        expect(buildPublicCampaignDTO(c, sectors, settings, Date.now(), false).publicState).toBe(
          'paused'
        )
        expect(holdPrize(db, { slug: c.slug, action: 'draw', revision: 1 })).toMatchObject({
          ok: false,
          code: 'CAMPAIGN_PAUSED',
        })
        expect(
          executeAtomicSpin(db, {
            campaignSlug: c.slug,
            canonicalPhone: '+79000000110',
            idempotencyKey: randomUUID(),
            pdnConsent: true,
            clientIp: '127.0.0.1',
            userAgent: 'test',
          })
        ).toMatchObject({ ok: false, code: 'CAMPAIGN_PAUSED' })
      }
      for (const invalid of ['{', 'null', '[]', '{"pageLayout":"unknown"}']) {
        db.prepare('UPDATE campaigns SET appearance_config_json=?').run(invalid)
        checkPaused()
      }
      db.exec(
        `UPDATE campaigns SET appearance_config_json='{"pageLayout":"spin_first","metaTitle":""}',name='internal-only'`
      )
      for (const statement of [
        "UPDATE campaign_sectors SET prize_payload_json='{'",
        "UPDATE campaign_sectors SET prize_payload_json='{}'",
        "UPDATE campaign_sectors SET prize_payload_json='{\"amountRub\":100}',offer_rules_json='[]'",
        "UPDATE campaign_sectors SET offer_rules_json='{}',result_override_json='{'",
      ]) {
        db.exec(statement)
        checkPaused()
      }
      expect(db.prepare('SELECT * FROM spin_holds').all()).toHaveLength(0)
      expect(db.prepare('SELECT * FROM entitlements').all()).toHaveLength(0)
    } finally {
      db.close()
    }
  })

  it.each(['form_first', 'spin_first'] as const)(
    'keeps %s through reservation, issuance, replay and redemption',
    (variant) => {
      const h = setupTestDb()
      const db = h.sqlite
      try {
        seedActiveCampaign(h)
        const pageLayout = variant === 'form_first' ? 'spin_first' : 'form_first'
        db.prepare('UPDATE campaigns SET appearance_config_json=?').run(
          JSON.stringify({ pageLayout, compareLayouts: true })
        )
        const c = db.prepare('SELECT * FROM campaigns').get() as DbCampaignRow
        const journey = randomUUID()
        const now = Date.now()
        const range = { campaignId: c.id, fromMs: null, toMs: null, nowMs: now + 1000 }
        markJourney(db, c, journey, now, 'open', undefined, { variant, compact: true })
        markJourney(db, c, journey, now + 1, 'open', undefined, { variant, compact: false })
        for (const step of ['landed', 'download', 'copy'] as const)
          markJourney(db, c, journey, now + 1, step)
        expect(readCohorts(db, range).cohorts[0]).toMatchObject({
          mode: variant,
          landed: 0,
          downloaded: 0,
          copied: 0,
        })
        const issue = {
          journey,
          revision: c.offer_revision,
          campaignSlug: c.slug,
          canonicalPhone: '+79000000112',
          idempotencyKey: randomUUID(),
          pdnConsent: true as const,
          clientIp: '127.0.0.1',
          userAgent: 'test',
        }
        expect(executeAtomicSpin(db, issue)).toMatchObject({ ok: false, code: 'OFFER_CHANGED' })
        const hold = holdPrize(
          db,
          { slug: c.slug, revision: c.offer_revision, action: 'draw', journey, variant },
          now + 2
        )
        expect(hold.ok).toBe(variant === 'spin_first')
        if (hold.ok) {
          markJourney(db, c, journey, now + 2, 'landed')
          expect(readCohorts(db, range).kpis).toMatchObject({ unclaimed: 1, cohortIssued: 0 })
        }
        const result = executeAtomicSpin(
          db,
          {
            ...issue,
            variant,
            ...(hold.ok
              ? {
                  token: hold.token,
                  selection: { sectorId: hold.prize.winningSectorId, respun: false },
                }
              : {}),
          },
          { nowMs: now + 3 }
        )
        if (!result.ok) throw Error(result.message)
        if (hold.ok)
          expect(
            holdPrize(
              db,
              {
                slug: c.slug,
                revision: c.offer_revision,
                action: 'draw',
                journey,
                variant,
                pendingToken: hold.token,
                token: hold.token,
              },
              now + 4
            )
          ).toMatchObject({ ok: false, code: 'ALREADY_PARTICIPATED' })
        expect(executeAtomicSpin(db, issue, { nowMs: now + 4 })).toMatchObject({
          ok: true,
          replayed: true,
        })
        for (const step of ['landed', 'copy', 'download', 'copy'] as const)
          markJourney(db, c, journey, now + 5, step)
        expect(
          redeemEntitlementAtomic(db, {
            entitlementId: result.entitlement.id,
            actorUserId: 'u-admin',
            actorRole: 'admin_marketer',
            nowMs: now + 6,
          }).ok
        ).toBe(true)
        const report = readAnalyticsOverview(db, range)
        expect(report.comparisons).toEqual([
          { revision: c.offer_revision, mode: variant, entries: 1, issued: 1, redeemed: 1 },
        ])
        expect(report.cohorts[0]).toMatchObject({
          landed: 1,
          unclaimed: 0,
          copied: 1,
          downloaded: 1,
        })
        expect(readAnalyticsOverview(db, { ...range, campaignId: null }).comparisons).toEqual([])
      } finally {
        db.close()
      }
    }
  )
  it.each(['spin_first', 'form_first'])(
    'one reservation and one certificate for %s under retries and second choice',
    (pageLayout) => {
      const handle = setupTestDb()
      const db = handle.sqlite
      try {
        seedActiveCampaign(handle, {
          isGuaranteed: false,
          sectors: [
            { id: 'one', shortLabel: '1', weight: 1, stockCap: 1 },
            { id: 'two', shortLabel: '2', weight: 1, stockCap: 1 },
          ],
        })
        db.prepare('UPDATE campaigns SET appearance_config_json=?').run(
          JSON.stringify({ pageLayout, allowRespin: true })
        )
        const c = db.prepare('SELECT * FROM campaigns').get() as DbCampaignRow
        const now = Date.now()
        const phone = '+79000000100'
        const journey = randomUUID()
        const first = holdPrize(
          db,
          { slug: c.slug, action: 'draw', revision: 1, phone, journey },
          now
        )
        if (!first.ok) throw Error(first.message)
        expect(first.prize.landingOffsetRatio).toBeGreaterThanOrEqual(0.2)
        expect(first.prize.landingOffsetRatio).toBeLessThanOrEqual(0.8)
        expect(drawPool(db, c, now)).toHaveLength(1)
        expect(drawPool(db, c, now + 300001)).toHaveLength(2)
        expect(
          holdPrize(db, { slug: c.slug, action: 'draw', revision: 1, phone, journey }, now + 1)
        ).toMatchObject({ ok: false, code: 'COOKIE_REQUIRED' })
        expect(drawPool(db, c, now + 1)).toHaveLength(1)
        const args = { slug: c.slug, revision: 1, phone, token: first.token, journey }
        expect(holdPrize(db, { ...args, action: 'draw' }, now + 1)).toEqual(first)
        const second = holdPrize(db, { ...args, action: 'respin' }, now + 2)
        if (!second.ok) throw Error(second.message)
        expect(second.prize.winningSectorId).not.toBe(first.prize.winningSectorId)
        expect(second.prize.expiresAtMs).toBe(first.prize.expiresAtMs)
        expect(second.prize.firstPrize).toEqual({
          winningSectorId: first.prize.winningSectorId,
          landingOffsetRatio: first.prize.landingOffsetRatio,
        })
        expect(holdPrize(db, { ...args, action: 'respin' }, now + 3)).toEqual(second)
        expect(holdPrize(db, { ...args, action: 'restore' }, now + 4)).toEqual(second)
        expect(drawPool(db, c, now + 4)).toHaveLength(0)
        expect(drawPool(db, c, first.prize.expiresAtMs)).toHaveLength(2)
        expect(holdPrize(db, { slug: c.slug, action: 'draw', revision: 1, phone })).toMatchObject({
          ok: false,
          code: 'BUSY',
        })
        expect(db.prepare('SELECT * FROM leads').all()).toHaveLength(0)
        const [chosen, other] =
          pageLayout === 'form_first'
            ? ([first.prize, second.prize] as const)
            : ([second.prize, first.prize] as const)
        const input = {
          campaignSlug: c.slug,
          canonicalPhone: phone,
          idempotencyKey: randomUUID(),
          pdnConsent: true as const,
          clientIp: '127.0.0.1',
          userAgent: 'test',
          journey,
          token: first.token,
          selection: { sectorId: chosen.winningSectorId, respun: true },
        }
        for (const bad of [
          { token: undefined },
          { selection: undefined },
          { selection: { sectorId: first.prize.winningSectorId, respun: false } },
          { selection: { sectorId: 'not-reserved', respun: true } },
          { revision: 2 },
        ]) {
          expect(executeAtomicSpin(db, { ...input, ...bad }).ok).toBe(false)
        }
        expect(executeAtomicSpin(db, input, { nowMs: now + 300000 }).ok).toBe(false)
        if (pageLayout === 'form_first') {
          expect(executeAtomicSpin(db, { ...input, canonicalPhone: '+79000000101' })).toMatchObject(
            {
              ok: false,
              code: 'PHONE_REQUIRED',
            }
          )
          expect(holdPrize(db, { ...args, action: 'restore' })).toEqual(second)
        }
        const issued = executeAtomicSpin(db, input)
        if (!issued.ok) throw Error(issued.message)
        expect(issued.winningSectorId).toBe(chosen.winningSectorId)
        expect(issued.landingOffsetRatio).toBe(chosen.landingOffsetRatio)
        expect(drawPool(db, c, now + 5).map((s) => s.id)).toEqual([other.winningSectorId])
        expect(
          executeAtomicSpin(db, {
            ...input,
            selection: { sectorId: other.winningSectorId, respun: true },
          }).ok
        ).toBe(false)
        expect(issued.recoverySecret).toBeTruthy()
        expect(executeAtomicSpin(db, { ...input, token: undefined })).toMatchObject({
          ok: true,
          replayed: true,
          recoverySecret: null,
          entitlement: { code: issued.entitlement.code },
        })
        expect(executeAtomicSpin(db, input)).toMatchObject({
          ok: true,
          replayed: true,
          recoverySecret: issued.recoverySecret,
          entitlement: { code: issued.entitlement.code },
        })
        expect(executeAtomicSpin(db, { ...input, canonicalPhone: '+79000000101' }).ok).toBe(false)
        expect(executeAtomicSpin(db, { ...input, idempotencyKey: randomUUID() })).toMatchObject({
          ok: false,
          code: 'ALREADY_PARTICIPATED',
        })
        expect(db.prepare('SELECT * FROM spin_holds').all()).toHaveLength(0)
        // A phone that already took part is turned away before a new reservation, in both modes.
        expect(
          holdPrize(db, { slug: c.slug, action: 'draw', revision: 1, phone }, now + 5)
        ).toMatchObject({ ok: false, code: 'ALREADY_PARTICIPATED' })
        if (pageLayout === 'spin_first')
          expect(holdPrize(db, { slug: c.slug, action: 'draw', revision: 1 }, now + 5).ok).toBe(
            true
          )
        db.prepare('DELETE FROM spin_holds').run()
        expect(db.prepare('SELECT * FROM entitlements').all()).toHaveLength(1)
        expect(db.prepare('SELECT mode,issued_ms,respin_ms FROM journeys').all()).toEqual([
          { mode: pageLayout, issued_ms: expect.any(Number), respin_ms: now + 2 },
        ])
      } finally {
        db.close()
      }
    }
  )
  it('counts a mature entry cohort at the MSK boundary independent of click, visit and redemption dates', () => {
    const h = setupTestDb()
    const db = h.sqlite
    try {
      seedActiveCampaign(h)
      const campaign = db.prepare('SELECT * FROM campaigns').get() as DbCampaignRow
      const day = '2026-10-12'
      const first = mskDateStartMs(day)
      const last = mskDateEndInclusiveMs(day)
      const range = {
        campaignId: campaign.id,
        fromMs: first,
        toMs: last,
        nowMs: last + VISIT_WINDOW_MS - 1,
      }
      markJourney(db, campaign, randomUUID(), first - 1, 'open')
      markJourney(db, campaign, randomUUID(), last + 1, 'open')
      markJourney(db, campaign, randomUUID(), first, 'open', undefined, { untracked: true })
      for (const [index, at] of [first, first + 1, first + 2, last].entries()) {
        const journey = randomUUID()
        markJourney(db, campaign, journey, at, 'open')
        markJourney(db, campaign, journey, at + 1, 'open')
        markJourney(db, campaign, journey, at + 2, 'click') // cannot claim a click before issuance
        if (index === 3) continue
        const result = executeAtomicSpin(
          db,
          {
            journey,
            campaignSlug: campaign.slug,
            canonicalPhone: '+7900000110' + index,
            idempotencyKey: randomUUID(),
            pdnConsent: true,
            clientIp: '127.0.0.1',
            userAgent: 'test',
          },
          { nowMs: at + 3 }
        )
        if (!result.ok) throw Error(result.message)
        if (index === 0) {
          markJourney(db, campaign, journey, at + 4, 'click')
          markJourney(db, campaign, journey, at + 5, 'click')
          db.prepare('UPDATE journeys SET booked_ms=? WHERE started_ms=? AND untracked=0').run(
            at + 6,
            at
          )
        } else if (index === 1) {
          db.prepare('UPDATE journeys SET visited_ms=? WHERE started_ms=?').run(
            at + VISIT_WINDOW_MS,
            at
          )
        } else {
          db.prepare('UPDATE journeys SET visited_ms=? WHERE started_ms=?').run(
            at + VISIT_WINDOW_MS + 1,
            at
          )
          const actor = {
            entitlementId: result.entitlement.id,
            actorUserId: 'u-admin',
            actorRole: 'admin_marketer',
          }
          expect(redeemEntitlementAtomic(db, { ...actor, nowMs: at + 8 }).ok).toBe(true)
          expect(readCohorts(db, range).kpis.cohortRedeemed).toBe(1)
          expect(
            unredeemEntitlementAtomic(db, { ...actor, reason: 'Ошибка оператора', nowMs: at + 9 })
              .ok
          ).toBe(true)
        }
      }
      const report = readCohorts(db, range)
      expect(report.untrackedEntries).toBe(1)
      expect(report.cohorts).toHaveLength(1)
      expect(report.cohorts[0]).toMatchObject({
        mode: 'form_first',
        entries: 4,
        issued: 3,
        clicks: 1,
        bookings: 1,
        visits: 2,
        mature: 3,
        visits30: 1,
        redeemed: 0,
        unresolved: 1,
      })
      expect(readCohorts(db, { ...range, nowMs: range.nowMs + 1 }).cohorts[0]?.mature).toBe(4)
    } finally {
      db.close()
    }
  })

  it('replays the exact original contact after publication and preserves the accepted document edition', () => {
    const h = setupTestDb()
    const db = h.sqlite
    try {
      seedActiveCampaign(h)
      const input = {
        campaignSlug: 'bellarti-test',
        canonicalPhone: '+79000008888',
        idempotencyKey: randomUUID(),
        revision: 1,
        pdnConsent: true as const,
        clientIp: '127.0.0.1',
        userAgent: 'test',
        submittedFields: { name: '', email: '', visit_type: '', messenger: '' },
      }
      expect(
        executeAtomicSpin(db, {
          ...input,
          submittedFields: { ...input.submittedFields, email: 'hidden@example.test' },
        })
      ).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' })
      expect(db.prepare('SELECT 1 FROM leads').get()).toBeUndefined()
      const first = executeAtomicSpin(db, input)
      if (!first.ok) throw Error(first.message)
      const next = loadAdminCampaignDetail(db, 'cmp-1')!.live
      const name = next.form.fields.find((f) => f.key === 'name')!
      name.enabled = name.required = true
      next.legal.pdnDocument = 'Test consent v2'
      next.legal.organizerLegalLine = 'Новая редакция реквизитов'
      const published = applyCampaignPayloadLive(db, {
        campaignId: 'cmp-1',
        payload: next,
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
        auditAction: 'CAMPAIGN_UPDATE_LIVE',
      })
      expect(published.ok).toBe(true)
      expect(executeAtomicSpin(db, input)).toMatchObject({
        ok: true,
        replayed: true,
        entitlement: first.entitlement,
      })
      expect(
        executeAtomicSpin(db, {
          ...input,
          submittedFields: { ...input.submittedFields, name: 'Другой гость' },
        }).ok
      ).toBe(false)
      expect(executeAtomicSpin(db, { ...input, idempotencyKey: randomUUID() })).toMatchObject({
        ok: false,
        code: 'OFFER_CHANGED',
      })
      expect(
        JSON.parse(db.prepare('SELECT content_json FROM policy_editions').pluck().get() as string)
          .pdnDocument
      ).toBe('Test consent')
      expect(db.prepare('SELECT id FROM leads').all()).toHaveLength(1)
    } finally {
      db.close()
    }
  })

  it('exports 5001 distinct rows in stable order at one timestamp and flags amounts strictly above 4000', () => {
    const h = setupTestDb()
    const db = h.sqlite
    try {
      seedActiveCampaign(h)
      db.exec(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<5001)
        INSERT INTO leads(id,opaque_id,campaign_id,canonical_phone,display_name,email,custom_fields_json,follow_up_status,attribution_json,consent_snapshot_json,marketing_consent,created_at_ms)
        SELECT printf('id%05d',n),printf('lead%05d',n),'cmp-1',printf('+790000%05d',n),'=test','','{}','NEW','{}','{}',0,1700000000000 FROM seq;
        INSERT INTO entitlements(id,lead_id,campaign_id,sector_id,idempotency_key_hash,idempotency_expires_at_ms,opaque_lookup_token,code,code_mode,status,expires_at_ms,terms_snapshot_json,created_at_ms)
        SELECT 'ent'||id,id,campaign_id,'cmp-1-fall',id,1700000000010,'lookup'||id,'REME-'||id,'AUTO_GENERATED','ISSUED',1900000000000,
          json_object('benefitKind','GIFT','valuationRub',CASE WHEN id='id00001' THEN 4000 ELSE 4000.01 END),created_at_ms FROM leads`)
      const rows = Array.from(exportLeads(db, { page: 2, pageSize: 1 }).rows)
      expect(rows.length).toBe(5001)
      expect(new Set(rows.map((r) => r[0])).size).toBe(5001)
      expect(rows[0]?.[0]).toBe('lead00001')
      expect(rows[0]?.at(-1)).toBe('Нет')
      expect(rows.at(-1)?.[0]).toBe('lead05001')
      expect(rows.at(-1)?.at(-1)).toBe('Да')
    } finally {
      db.close()
    }
  }, 20000)

  it('keeps the first prize and unused retry if the only alternative was reserved in another tab', () => {
    const h = setupTestDb()
    const db = h.sqlite
    try {
      seedActiveCampaign(h, {
        isGuaranteed: false,
        sectors: [
          { id: 'one', shortLabel: '1', weight: 1, stockCap: 1 },
          { id: 'two', shortLabel: '2', weight: 1, stockCap: 1 },
        ],
      })
      db.prepare('UPDATE campaigns SET appearance_config_json=?').run(
        JSON.stringify({ pageLayout: 'spin_first', allowRespin: true })
      )
      const now = Date.now()
      const args = { slug: 'bellarti-test', revision: 1, action: 'draw' as const }
      const first = holdPrize(db, { ...args, journey: randomUUID() }, now)
      const other = holdPrize(db, { ...args, journey: randomUUID() }, now + 1)
      if (!first.ok || !other.ok) throw Error('Could not reserve both gifts')
      expect(first.prize.canRespin).toBe(true)
      expect(other.prize.canRespin).toBe(false)
      const unchanged = { ...first, prize: { ...first.prize, canRespin: false } }
      for (const action of ['restore', 'respin'] as const) {
        expect(holdPrize(db, { ...args, action, token: first.token }, now + 2)).toEqual(unchanged)
      }
      expect(db.prepare('SELECT 1 FROM spin_holds WHERE respun=1').get()).toBeUndefined()
      expect(db.prepare('SELECT 1 FROM journeys WHERE respin_ms IS NOT NULL').get()).toBeUndefined()
      expect(db.prepare('SELECT 1 FROM leads').get()).toBeUndefined()
      const issued = executeAtomicSpin(
        db,
        {
          campaignSlug: args.slug,
          token: first.token,
          selection: { sectorId: first.prize.winningSectorId, respun: false },
          idempotencyKey: randomUUID(),
          canonicalPhone: '+79000000109',
          pdnConsent: true,
          clientIp: '127.0.0.1',
          userAgent: 'test',
        },
        { nowMs: now + 3 }
      )
      expect(issued).toMatchObject({ ok: true, winningSectorId: first.prize.winningSectorId })
    } finally {
      db.close()
    }
  })

  it('keeps a single entry after reloads, ignores recovery-only clicks and expires anonymous reservations', () => {
    const h = setupTestDb()
    const db = h.sqlite
    try {
      seedActiveCampaign(h, {
        isGuaranteed: false,
        sectors: [{ id: 'last', weight: 1, shortLabel: 'gift', stockCap: 1 }],
      })
      db.prepare('UPDATE campaigns SET appearance_config_json=?').run(
        JSON.stringify({ pageLayout: 'spin_first', allowRespin: false })
      )
      const c = db.prepare('SELECT * FROM campaigns').get() as DbCampaignRow
      const now = Date.now(),
        journey = randomUUID()
      markJourney(db, c, journey, now, 'open')
      markJourney(db, c, journey, now + 10, 'open')
      markJourney(db, c, randomUUID(), now + 12, 'click')
      const args = { action: 'draw' as const, revision: 1, slug: c.slug, journey }
      const first = holdPrize(db, args, now)
      if (!first.ok) throw Error(first.message)
      expect(first.prize.canRespin).toBe(false)
      expect(
        holdPrize(db, { ...args, token: first.token, action: 'respin' }, now + 14)
      ).toMatchObject({ ok: false, code: 'MODE_INVALID' })
      expect(holdPrize(db, { ...args, journey: randomUUID() }, now + 15)).toMatchObject({
        ok: false,
        code: 'BUSY',
      })
      expect(db.prepare('SELECT started_ms,mode FROM journeys').all()).toEqual([
        { started_ms: now, mode: 'spin_first' },
      ])
      expect(
        holdPrize(db, { ...args, token: first.token, action: 'restore' }, first.prize.expiresAtMs)
      ).toMatchObject({ ok: false, code: 'HOLD_EXPIRED' })
      const last = holdPrize(db, { ...args, journey: randomUUID() }, first.prize.expiresAtMs)
      if (!last.ok) throw Error(last.message)
      expect(db.prepare('SELECT * FROM leads').all()).toHaveLength(0)
      expect(db.prepare('SELECT * FROM spin_holds').all()).toHaveLength(1)
      const at = first.prize.expiresAtMs + 1
      expect(
        executeAtomicSpin(
          db,
          {
            token: last.token,
            selection: { sectorId: last.prize.winningSectorId, respun: false },
            campaignSlug: c.slug,
            canonicalPhone: '+79000000101',
            idempotencyKey: randomUUID(),
            pdnConsent: true,
            clientIp: '127.0.0.1',
            userAgent: 'test',
          },
          { nowMs: at }
        ).ok
      ).toBe(true)
      expect(
        db.prepare("SELECT id FROM telegram_deliveries WHERE event_type='EXHAUSTED'").all()
      ).toHaveLength(1)
      expect(holdPrize(db, { ...args, journey: randomUUID() }, at + 1)).toMatchObject({
        ok: false,
        code: 'CAMPAIGN_EXHAUSTED',
      })
    } finally {
      db.close()
    }
  })

  it('AT-01 & AT-10: public DTO hides all weights/stock/codes and falls back from AUTO_HIDE at |E|==1', () => {
    const handle = setupTestDb()
    try {
      seedActiveCampaign(handle, {
        exhaustedMode: 'AUTO_HIDE',
        sectors: [
          { id: 's1', shortLabel: '6 000 ₽', weight: 50, stockCap: 1 },
          { id: 's2', shortLabel: '1 500 ₽', weight: 50, stockCap: null },
        ],
      })
      // Deplete s1 so |E| == 1
      handle.sqlite.prepare("UPDATE campaign_sectors SET issued_count = 1 WHERE id = 's1'").run()

      const cmp = handle.sqlite
        .prepare("SELECT * FROM campaigns WHERE id = 'cmp-1'")
        .get() as DbCampaignRow
      const secs = handle.sqlite
        .prepare("SELECT * FROM campaign_sectors WHERE campaign_id = 'cmp-1'")
        .all() as DbSectorRow[]
      const dto = buildPublicCampaignDTO(cmp, secs, getClinicSettingsRow(handle.sqlite))

      // AT-10: Must keep >=2 slices visible (fallback to MARK_DEPLETED)
      expect(dto.sectors).toHaveLength(2)
      expect(dto.sectors[0]!.isDepleted).toBe(true)
      expect(dto.sectors[1]!.isDepleted).toBe(false)

      // AT-01: Zero sensitive fields serialized anywhere in public payload
      const rawJson = JSON.stringify(dto)
      expect(rawJson).not.toContain('"weight"')
      expect(rawJson).not.toContain('"stockCap"')
      expect(rawJson).not.toContain('"issuedCount"')
      expect(rawJson).not.toContain('"remainingStock"')
      expect(rawJson).not.toContain('"codePrefix"')
      expect(rawJson).not.toContain('"staticCode"')
    } finally {
      handle.sqlite.close()
    }
  })

  it('AT-02, AT-04, AT-05, AT-07, AT-08, A1, A2, A6, A11: atomic spin, 500 unique codes, idempotency, cooldown & PII-free Telegram', () => {
    const handle = setupTestDb()
    try {
      seedActiveCampaign(handle, {
        id: 'cmp-a',
        slug: 'camp-a',
        cooldownMode: 'CLINIC_COOLDOWN_DAYS',
        cooldownDays: 30,
        sectors: [
          { id: 'hero', shortLabel: '6 000 ₽', weight: 900, stockCap: 1, lowStockThreshold: 1 },
          { id: 'fall', shortLabel: '1 500 ₽', weight: 100, stockCap: null },
        ],
      })
      seedActiveCampaign(handle, {
        id: 'cmp-b',
        slug: 'camp-b',
        cooldownMode: 'CLINIC_COOLDOWN_DAYS',
        cooldownDays: 30,
        sectors: [
          { id: 'b1', shortLabel: '2 000 ₽', weight: 50, stockCap: null },
          { id: 'b2', shortLabel: '1 000 ₽', weight: 50, stockCap: null },
        ],
      })

      // AT-04: 25 participants contend for stock_cap=1 hero prize
      const results = Array.from({ length: 25 }, (_, i) =>
        executeAtomicSpin(handle.sqlite, {
          campaignSlug: 'camp-a',
          idempotencyKey: randomUUID(),
          canonicalPhone: `+790000010${String(i).padStart(2, '0')}`,
          displayName: `Пациент ${i}`,
          pdnConsent: true,
          clientIp: '127.0.0.1',
          userAgent: 'Vitest',
        })
      )
      expect(results.every((r) => r.ok)).toBe(true)
      const heroWins = results.filter((r) => r.ok && r.winningSectorId === 'hero')
      const fallbackWins = results.filter((r) => r.ok && r.winningSectorId === 'fall')
      expect(heroWins).toHaveLength(1)
      expect(fallbackWins).toHaveLength(24)

      // AT-02: New draws use only the central 60% of the winning wedge.
      for (const r of results) {
        if (r.ok) {
          expect(r.landingOffsetRatio).toBeGreaterThanOrEqual(0.2)
          expect(r.landingOffsetRatio).toBeLessThanOrEqual(0.8)
        }
      }

      // AT-07 / A2: Double-tap with same idempotencyKey replays exact committed result
      // Only the unlimited sector remains. Its booking destination freezes on issuance.
      const booking = {
        bookingLabel: 'Записаться на уход',
        sqnsUrl: 'https://app3.sqns.ru/#/service/12',
      }
      handle.sqlite
        .prepare("UPDATE campaign_sectors SET result_override_json = ? WHERE id = 'fall'")
        .run(JSON.stringify(booking))
      const idempKey = randomUUID()
      const first = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'camp-a',
        idempotencyKey: idempKey,
        canonicalPhone: '+79112223344',
        displayName: 'Мария',
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      handle.sqlite
        .prepare("UPDATE campaign_sectors SET result_override_json = NULL WHERE id = 'fall'")
        .run()
      const second = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'camp-a',
        idempotencyKey: idempKey,
        canonicalPhone: '+79112223344',
        displayName: 'Мария',
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      expect(first.ok && second.ok).toBe(true)
      if (first.ok && second.ok) {
        expect(first.replayed).toBe(false)
        expect(second.replayed).toBe(true)
        expect(second.entitlement.code).toBe(first.entitlement.code)
        for (const spin of [first, second]) {
          expect(spin.entitlement.bookingLabel).toBe(booking.bookingLabel)
          // Only campaign attribution is passed to SQNS.
          expect(spin.entitlement.sqnsBookingUrl).toBe(`${booking.sqnsUrl}?utm_source=wheel_camp-a`)
        }
      }

      // Past 15-minute idempotency window (A2, A3): same idempotencyKey MUST NOT replay code
      const afterIdempWindow = executeAtomicSpin(
        handle.sqlite,
        {
          campaignSlug: 'camp-a',
          idempotencyKey: idempKey,
          canonicalPhone: '+79112223344',
          displayName: 'Мария',
          pdnConsent: true,
          clientIp: '127.0.0.1',
          userAgent: 'Vitest',
        },
        { nowMs: Date.now() + 16 * 60 * 1000 }
      )
      expect(afterIdempWindow.ok).toBe(false)
      if (!afterIdempWindow.ok) {
        expect(afterIdempWindow.code).toBe('ALREADY_PARTICIPATED')
        if (first.ok) expect(afterIdempWindow.message).not.toContain(first.entitlement.code)
      }

      // AT-08: Clean browser duplicate phone denied with ZERO code/prize disclosure
      const dup = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'camp-a',
        idempotencyKey: randomUUID(),
        canonicalPhone: '+79112223344',
        displayName: 'Другое Имя',
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      expect(dup.ok).toBe(false)
      if (!dup.ok) {
        expect(dup.code).toBe('ALREADY_PARTICIPATED')
        if (first.ok) {
          expect(dup.message).not.toContain(first.entitlement.code)
        }
      }

      // A1: Cross-campaign cooldown atomically blocks same phone on camp-b
      const cross = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'camp-b',
        idempotencyKey: randomUUID(),
        canonicalPhone: '+79112223344',
        displayName: 'Мария',
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      expect(cross.ok).toBe(false)
      if (!cross.ok) expect(cross.code).toBe('ALREADY_PARTICIPATED')

      // A6: Default Telegram outbox payload contains ZERO phone or displayName PII!
      const tgPayloads = handle.sqlite
        .prepare("SELECT payload_text FROM telegram_deliveries WHERE event_type = 'LEAD_WON'")
        .all() as Array<{ payload_text: string }>
      expect(tgPayloads.length).toBeGreaterThan(0)
      for (const row of tgPayloads) {
        expect(row.payload_text).not.toContain('+79112223344')
        expect(row.payload_text).not.toContain('911')
        expect(row.payload_text).not.toContain('Мария')
        expect(row.payload_text).toContain('/admin/leads/ld_')
      }

      // AT-05 / A11: 500 spins produce 500 unique unambiguous >=8-char codes with zero ambiguous chars
      const codes = new Set<string>()
      for (let i = 0; i < 500; i++) {
        const res = executeAtomicSpin(handle.sqlite, {
          campaignSlug: 'camp-b',
          idempotencyKey: randomUUID(),
          canonicalPhone: `+7955${String(i).padStart(7, '0')}`,
          pdnConsent: true,
          clientIp: '127.0.0.1',
          userAgent: 'Vitest',
        })
        expect(res.ok).toBe(true)
        if (res.ok) {
          const code = res.entitlement.code
          expect(code.startsWith('REME-')).toBe(true)
          expect(code.startsWith('TEST')).toBe(false)
          const randomPart = code.slice('REME-'.length)
          expect(randomPart.length).toBeGreaterThanOrEqual(8)
          expect(randomPart).not.toMatch(/[0O1Il]/)
          codes.add(code)
        }
      }
      expect(codes.size).toBe(500)
    } finally {
      handle.sqlite.close()
    }
  })

  it.each(['FIXED_DATE', 'RELATIVE_DAYS'] as const)(
    'bounds holds and issue by %s even without a campaign end',
    (mode) => {
      const handle = setupTestDb()
      const db = handle.sqlite
      try {
        const date = '2026-12-14'
        const end = mskDateEndInclusiveMs(date)
        seedActiveCampaign(handle, {
          validityMode: mode,
          validityFixedDate: mode === 'FIXED_DATE' ? date : null,
        })
        db.prepare(
          'UPDATE campaigns SET redemption_hard_cutoff_date=?, appearance_config_json=?'
        ).run(mode === 'RELATIVE_DAYS' ? date : null, JSON.stringify({ pageLayout: 'spin_first' }))
        const c = db.prepare('SELECT * FROM campaigns').get() as DbCampaignRow
        const sectors = db.prepare('SELECT * FROM campaign_sectors').all() as DbSectorRow[]
        const publicAt = (now: number) =>
          buildPublicCampaignDTO(c, sectors, getClinicSettingsRow(db), now)
        expect(publicAt(end)).toMatchObject({ publicState: 'wheel', endsAtMs: end })
        expect(publicAt(end + 1).publicState).toBe('ended')
        const args = { action: 'draw' as const, revision: 1, slug: c.slug }
        const hold = holdPrize(db, args, end - 15000)
        if (!hold.ok) throw Error(hold.message)
        expect(hold.prize.expiresAtMs).toBe(end + 1)
        expect(holdPrize(db, args, end + 1)).toMatchObject({ ok: false, code: 'CAMPAIGN_ENDED' })
        const claim = {
          campaignSlug: c.slug,
          canonicalPhone: '+79000000102',
          pdnConsent: true as const,
          idempotencyKey: randomUUID(),
          clientIp: '127.0.0.1',
          userAgent: 'test',
          token: hold.token,
          selection: { sectorId: hold.prize.winningSectorId, respun: false },
        }
        expect(executeAtomicSpin(db, claim, { nowMs: end + 1 })).toMatchObject({
          ok: false,
          code: 'CAMPAIGN_ENDED',
        })
        expect(db.prepare('SELECT COUNT(*) FROM leads').pluck().get()).toBe(0)
        expect(db.prepare('SELECT SUM(issued_count) FROM campaign_sectors').pluck().get()).toBe(0)
        expect(executeAtomicSpin(db, claim, { nowMs: end })).toMatchObject({
          ok: true,
          entitlement: { status: 'ISSUED', expiresAtMs: end },
        })
      } finally {
        db.close()
      }
    }
  )

  it('AT-11, AT-12, AT-13, AT-14, A8: MSK expiry boundary, frozen snapshots, mid-form cutoff, concurrent redeem race & state machine', () => {
    const handle = setupTestDb()
    try {
      const dec14EndMs = mskDateEndInclusiveMs('2026-12-14')
      seedActiveCampaign(handle, {
        id: 'cmp-msk',
        slug: 'msk-test',
        validityMode: 'FIXED_DATE',
        validityFixedDate: '2026-12-14',
        endsAtMs: dec14EndMs,
      })

      // AT-13: Mid-form cutoff after ends_at_ms persists ZERO leads/entitlements
      const afterCutoff = executeAtomicSpin(
        handle.sqlite,
        {
          campaignSlug: 'msk-test',
          idempotencyKey: randomUUID(),
          canonicalPhone: '+79221112233',
          displayName: 'Поздний визит',
          pdnConsent: true,
          clientIp: '127.0.0.1',
          userAgent: 'Vitest',
        },
        { nowMs: dec14EndMs + 2000 }
      )
      expect(afterCutoff.ok).toBe(false)
      if (!afterCutoff.ok) expect(afterCutoff.code).toBe('CAMPAIGN_ENDED')
      const leadCntAfterReject = (
        handle.sqlite.prepare('SELECT COUNT(*) AS cnt FROM leads').get() as { cnt: number }
      ).cnt
      expect(leadCntAfterReject).toBe(0)

      // Issue two valid entitlements before cutoff
      const win1 = executeAtomicSpin(
        handle.sqlite,
        {
          campaignSlug: 'msk-test',
          idempotencyKey: randomUUID(),
          canonicalPhone: '+79221112234',
          displayName: 'Елена',
          pdnConsent: true,
          clientIp: '127.0.0.1',
          userAgent: 'Vitest',
        },
        { nowMs: dec14EndMs - 60_000 }
      )
      const win2 = executeAtomicSpin(
        handle.sqlite,
        {
          campaignSlug: 'msk-test',
          idempotencyKey: randomUUID(),
          canonicalPhone: '+79221112235',
          displayName: 'Ольга',
          pdnConsent: true,
          clientIp: '127.0.0.1',
          userAgent: 'Vitest',
        },
        { nowMs: dec14EndMs - 60_000 }
      )
      expect(win1.ok && win2.ok).toBe(true)
      if (!win1.ok || !win2.ok) return

      // AT-11: 23:59:58 MSK succeeds; 00:00:01 MSK next day deterministically fails (EXPIRED)
      const redeemBefore = redeemEntitlementAtomic(handle.sqlite, {
        entitlementId: win1.entitlement.id,
        actorUserId: 'u-rec',
        actorRole: 'reception',
        nowMs: dec14EndMs - 1000,
      })
      expect(redeemBefore.ok).toBe(true)

      // AT-14: Second simultaneous redeem click fails cleanly with ALREADY_REDEEMED & staff name
      const redeemRace = redeemEntitlementAtomic(handle.sqlite, {
        entitlementId: win1.entitlement.id,
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
        nowMs: dec14EndMs - 500,
      })
      expect(redeemRace.ok).toBe(false)
      if (!redeemRace.ok) {
        expect(redeemRace.code).toBe('ALREADY_REDEEMED')
        expect(redeemRace.message).toContain('Демо Ресепшн')
      }

      // A8: EXTEND and VOID hard-blocked on REDEEMED
      const badExtend = extendEntitlementAtomic(handle.sqlite, {
        entitlementId: win1.entitlement.id,
        newExpiresDate: '2026-12-31',
        reason: 'Trying to extend redeemed',
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
      })
      expect(badExtend.ok).toBe(false)
      const badVoid = voidEntitlementAtomic(handle.sqlite, {
        entitlementId: win1.entitlement.id,
        reason: 'Trying to void redeemed',
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
      })
      expect(badVoid.ok).toBe(false)

      // AT-14 / A8: UNREDEEM clears redeemed_* and restores ISSUED
      const unredeem = unredeemEntitlementAtomic(handle.sqlite, {
        entitlementId: win1.entitlement.id,
        reason: 'Ошибочное погашение',
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
        nowMs: dec14EndMs - 100,
      })
      expect(unredeem.ok).toBe(true)
      const win1Row = handle.sqlite
        .prepare(
          'SELECT status, redeemed_at_ms, redeemed_by_user_id FROM entitlements WHERE id = ?'
        )
        .get(win1.entitlement.id) as {
        status: string
        redeemed_at_ms: number | null
        redeemed_by_user_id: string | null
      }
      expect(win1Row.status).toBe('ISSUED')
      expect(win1Row.redeemed_at_ms).toBeNull()
      expect(win1Row.redeemed_by_user_id).toBeNull()

      // AT-11: Redeem win2 at 2026-12-15 00:00:01 MSK fails deterministically as EXPIRED
      const expiredRedeem = redeemEntitlementAtomic(handle.sqlite, {
        entitlementId: win2.entitlement.id,
        actorUserId: 'u-rec',
        actorRole: 'reception',
        nowMs: dec14EndMs + 1500,
      })
      expect(expiredRedeem.ok).toBe(false)
      if (!expiredRedeem.ok) expect(expiredRedeem.code).toBe('ENTITLEMENT_EXPIRED')

      // AT-12: Campaign ends -> EXTEND still allowed on ENDED campaign & preserves originalExpiresAtMsk
      handle.sqlite.prepare("UPDATE campaigns SET status = 'ENDED' WHERE id = 'cmp-msk'").run()
      const ext = extendEntitlementAtomic(handle.sqlite, {
        entitlementId: win2.entitlement.id,
        newExpiresDate: '2026-12-31',
        reason: 'Перенос визита по болезни',
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
        nowMs: dec14EndMs + 5000,
      })
      expect(ext.ok).toBe(true)

      // VOID nulls recovery_token_hash, returns 0 stock, preserves anti-repeat
      const issuedBeforeVoid = (
        handle.sqlite
          .prepare("SELECT issued_count FROM campaign_sectors WHERE id = 'cmp-msk-hero'")
          .get() as { issued_count: number }
      ).issued_count
      const voidRes = voidEntitlementAtomic(handle.sqlite, {
        entitlementId: win1.entitlement.id,
        reason: 'Запрос администратора',
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
      })
      expect(voidRes.ok).toBe(true)
      const issuedAfterVoid = (
        handle.sqlite
          .prepare("SELECT issued_count FROM campaign_sectors WHERE id = 'cmp-msk-hero'")
          .get() as { issued_count: number }
      ).issued_count
      expect(issuedAfterVoid).toBe(issuedBeforeVoid)

      const recHash = (
        handle.sqlite
          .prepare('SELECT recovery_token_hash FROM entitlements WHERE id = ?')
          .get(win1.entitlement.id) as { recovery_token_hash: string | null }
      ).recovery_token_hash
      expect(recHash).toBeNull()
    } finally {
      handle.sqlite.close()
    }
  })

  it('applies the configured retention boundary to leads, journeys and events, leaving newer entries intact', () => {
    const h = setupTestDb()
    const db = h.sqlite
    try {
      seedActiveCampaign(h)
      const start = Date.now()
      db.exec('UPDATE clinic_settings SET data_retention_days=30')
      for (const n of [0, 1]) {
        const spin = executeAtomicSpin(
          db,
          {
            campaignSlug: 'bellarti-test',
            idempotencyKey: randomUUID(),
            journey: randomUUID(),
            canonicalPhone: '+7900000100' + n,
            pdnConsent: true,
            clientIp: '192.0.2.23',
            userAgent: 'test',
          },
          { nowMs: start + n }
        )
        expect(spin.ok).toBe(true)
      }
      const boundary = start + 30 * 86_400_000
      expect(runRetentionBatch(db, boundary).erasedLeads).toBe(0)
      db.prepare('UPDATE entitlements SET expires_at_ms=?').run(boundary)
      expect(runRetentionBatch(db, boundary + 1)).toMatchObject({
        erasedLeads: 1,
        voidedEntitlements: 0,
      })
      expect(
        db.prepare('SELECT canonical_phone FROM leads WHERE erased_at_ms IS NULL').pluck().all()
      ).toEqual(['+79000001001'])
      expect(db.prepare('SELECT started_ms FROM journeys').pluck().all()).toEqual([start + 1])
      expect(db.prepare('SELECT created_at_ms FROM campaign_events').pluck().all()).toEqual([
        start + 1,
      ])
      expect(runRetentionBatch(db, boundary + 1).erasedLeads).toBe(0)
    } finally {
      db.close()
    }
  })

  it('does not send the next notification if erased during a pending network call', async () => {
    const h = setupTestDb()
    const db = h.sqlite
    try {
      seedActiveCampaign(h, {
        sectors: [{ id: 'unlimited', shortLabel: 'Подарок', weight: 1, stockCap: null }],
      })
      db.exec(`UPDATE clinic_settings SET telegram_chat_ids_json='["-10010010","-10010011"]'`)
      const spin = executeAtomicSpin(db, {
        campaignSlug: 'bellarti-test',
        idempotencyKey: randomUUID(),
        canonicalPhone: '+79000001000',
        pdnConsent: true,
        clientIp: '192.0.2.23',
        userAgent: 'test',
      })
      expect(spin.ok).toBe(true)
      const leadIds = db.prepare('SELECT id FROM leads').pluck().all() as string[]
      expect(db.prepare('SELECT id FROM telegram_deliveries').all()).toHaveLength(2)
      let count = 0
      const outcome = await processPendingTelegramDeliveries(db, {
        botToken: 'test',
        fetchFn: async () => {
          count++
          eraseLeadsPiiAtomic(db, { leadIds, actorRole: 'admin_marketer', actorUserId: 'u-admin' })
          return new Response('OK')
        },
      })
      expect(count).toBe(1)
      expect(outcome.sent).toBe(0)
      expect(
        db.prepare("SELECT id FROM telegram_deliveries WHERE status='CANCELLED'").all()
      ).toHaveLength(2)
    } finally {
      db.close()
    }
  })

  it('rolls back the entire DSAR batch, then erases every campaign and entitlement status exactly once', () => {
    const handle = setupTestDb()
    const db = handle.sqlite
    try {
      const marker = 'dsar-canary@example.test'
      const phone = '+79000000011'
      const leadIds = ['ISSUED', 'REDEEMED', 'VOIDED', 'EXPIRED'].map((status, i) => {
        const slug = 'erase-' + i
        seedActiveCampaign(handle, { id: slug, slug })
        const won = executeAtomicSpin(db, {
          campaignSlug: slug,
          canonicalPhone: phone,
          displayName: marker,
          idempotencyKey: randomUUID(),
          journey: randomUUID(),
          pdnConsent: true,
          attribution: { utmSource: marker, utmCampaign: marker, referrer: marker },
          clientIp: '192.0.2.23',
          userAgent: marker,
        })
        if (!won.ok) throw Error(won.message)
        const id = db
          .prepare('SELECT id FROM leads WHERE opaque_id=?')
          .pluck()
          .get(won.leadOpaqueId) as string
        db.prepare(
          'UPDATE entitlements SET status=?,expires_at_ms=?,void_reason=?,redemption_note=? WHERE lead_id=?'
        ).run(
          status === 'EXPIRED' ? 'ISSUED' : status,
          status === 'EXPIRED' ? 1 : won.entitlement.expiresAtMs,
          marker,
          marker,
          id
        )
        db.prepare(
          'UPDATE leads SET marketing_consent=1,follow_up_note=?,next_contact_ms=100 WHERE id=?'
        ).run(marker, id)
        db.prepare(
          'UPDATE telegram_deliveries SET payload_text=?,last_error=? WHERE lead_id=?'
        ).run(marker, marker, id)
        return id
      })
      const erase = () =>
        eraseLeadsPiiAtomic(db, { leadIds, actorUserId: 'u-admin', actorRole: 'admin_marketer' })
      db.exec(`CREATE TRIGGER fail_erase BEFORE UPDATE ON leads WHEN OLD.campaign_id='erase-2'
        BEGIN SELECT raise(ABORT,'simulated failure'); END;`)
      expect(erase).toThrow('simulated failure')
      expect(db.prepare('SELECT id FROM leads WHERE canonical_phone=?').all(phone)).toHaveLength(4)
      expect(db.prepare("SELECT id FROM audit_logs WHERE action='DSAR_ERASE'").all()).toHaveLength(
        0
      )
      expect(db.prepare('SELECT id FROM journeys').all()).toHaveLength(4)
      db.exec('DROP TRIGGER fail_erase')
      expect(erase()).toMatchObject({ erasedLeads: 4, voidedEntitlements: 1 })
      expect(
        db
          .prepare('SELECT status,voided_at_ms,expires_at_ms FROM entitlements WHERE lead_id=?')
          .get(leadIds[3])
      ).toEqual({ status: 'ISSUED', voided_at_ms: null, expires_at_ms: 1 })
      expect(erase()).toEqual({ erasedLeads: 0, voidedEntitlements: 0, scrubbedDeliveries: 0 })
      const redeemedId = db
        .prepare("SELECT id FROM entitlements WHERE status='REDEEMED'")
        .pluck()
        .get() as string
      const erasedCertificate = {
        entitlementId: redeemedId,
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
        reason: 'Ошибка оператора',
      }
      expect(unredeemEntitlementAtomic(db, erasedCertificate)).toMatchObject({
        ok: false,
        code: 'ENTITLEMENT_NOT_FOUND',
      })
      expect(redeemEntitlementAtomic(db, erasedCertificate)).toMatchObject({
        ok: false,
        code: 'ENTITLEMENT_NOT_FOUND',
      })
      expect(db.prepare("SELECT id FROM audit_logs WHERE action='UNREDEEMED'").all()).toHaveLength(
        0
      )
      expect(db.prepare("SELECT id FROM entitlements WHERE status='REDEEMED'").all()).toHaveLength(
        1
      )
      expect(
        db.prepare('SELECT id FROM entitlements WHERE recovery_token_hash IS NOT NULL').all()
      ).toHaveLength(0)
      expect(db.prepare('SELECT id FROM journeys').all()).toHaveLength(0)
      for (const table of [
        'leads',
        'entitlements',
        'audit_logs',
        'campaign_events',
        'telegram_deliveries',
      ]) {
        const contents = JSON.stringify(db.prepare('SELECT * FROM ' + table).all())
        for (const value of [marker, phone, '192.0.2.23'])
          expect(contents, table).not.toContain(value)
      }
      expect(
        JSON.stringify(Array.from(exportLeads(db, { page: 1, pageSize: 20 }).rows))
      ).not.toContain(marker)
    } finally {
      db.close()
    }
  })

  it('A4, A5, A9, A10: complete 152-FZ DSAR erasure scrubs all tables & Telegram outbox handles retries + replenishment reset', async () => {
    const handle = setupTestDb()
    try {
      seedActiveCampaign(handle, {
        id: 'cmp-er',
        slug: 'erasure-test',
        isGuaranteed: false,
        sectors: [
          { id: 'er-1', shortLabel: '3 000 ₽', weight: 50, stockCap: 1, lowStockThreshold: 1 },
          { id: 'er-2', shortLabel: '1 000 ₽', weight: 50, stockCap: 1, lowStockThreshold: 1 },
        ],
      })

      const spin1 = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'erasure-test',
        idempotencyKey: randomUUID(),
        canonicalPhone: '+79000000040',
        displayName: 'Светлана Волкова',
        email: 'guest@example.test',
        pdnConsent: true,
        attribution: {
          utmSource: 'telegram_channel',
          utmCampaign: 'guest@example.test',
          yclid: 'secret-yclid-123',
          gclid: 'secret-gclid-123',
          fbclid: 'secret-fbclid-123',
          ymUid: 'secret-ym-999',
          entryUrl: 'https://wheel.reme-clinic.ru/c/erasure-test?yclid=secret-yclid-123',
          deviceType: 'mobile',
        },
        clientIp: '198.51.100.10',
        userAgent: 'iPhone Safari',
      })
      expect(spin1.ok).toBe(true)
      if (!spin1.ok) return

      const leadRowBefore = handle.sqlite
        .prepare('SELECT id FROM leads WHERE opaque_id = ?')
        .get(spin1.leadOpaqueId) as { id: string }

      writeAuditLog(handle.sqlite, {
        category: 'ENTITLEMENT',
        action: 'EXTEND',
        entityType: 'entitlement',
        entityId: spin1.entitlement.id,
        reason: 'contact: guest@example.test',
      })

      // Execute complete 152-FZ erasure
      const eraseRes = eraseLeadsPiiAtomic(handle.sqlite, {
        leadIds: [leadRowBefore.id],
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
      })
      expect(eraseRes.erasedLeads).toBe(1)
      expect(eraseRes.voidedEntitlements).toBe(1)
      expect(eraseRes.scrubbedDeliveries).toBeGreaterThanOrEqual(1)

      for (const table of [
        'campaign_events',
        'audit_logs',
        'telegram_deliveries',
        'leads',
        'entitlements',
      ]) {
        const rows = handle.sqlite.prepare(`SELECT * FROM ` + table).all()
        expect.soft(JSON.stringify(rows), table).not.toContain('guest@example.test')
      }
      // Verify ALL tables scrubbed cleanly
      const leadAfter = handle.sqlite
        .prepare('SELECT * FROM leads WHERE id = ?')
        .get(leadRowBefore.id) as Record<string, unknown>
      expect(leadAfter.canonical_phone).toBeNull()
      expect(leadAfter.display_name).toBeNull()
      expect(leadAfter.email).toBeNull()
      expect(leadAfter.marketing_consent).toBe(0)
      expect(leadAfter.erased_at_ms).not.toBeNull()
      expect(JSON.parse(String(leadAfter.attribution_json))).toEqual({
        deviceType: 'mobile',
        erasedAtMs: leadAfter.erased_at_ms,
      })
      expect(String(leadAfter.consent_snapshot_json)).not.toContain('198.51.100.10')
      expect(String(leadAfter.consent_snapshot_json)).not.toContain('iPhone Safari')
      expect(String(leadAfter.consent_snapshot_json)).toContain('policySha256')

      const entAfter = handle.sqlite
        .prepare(
          'SELECT status, void_reason, recovery_token_hash FROM entitlements WHERE lead_id = ?'
        )
        .get(leadRowBefore.id) as {
        status: string
        void_reason: string
        recovery_token_hash: string | null
      }
      expect(entAfter.status).toBe('VOIDED')
      expect(entAfter.void_reason).toBe('[ERASED]')
      expect(entAfter.recovery_token_hash).toBeNull()

      const tgAfter = handle.sqlite
        .prepare(
          'SELECT status, payload_text, last_error FROM telegram_deliveries WHERE lead_id = ?'
        )
        .all(leadRowBefore.id) as Array<{
        status: string
        payload_text: string
        last_error: string | null
      }>
      expect(tgAfter.every((t) => t.status === 'CANCELLED' && t.payload_text === '[ERASED]')).toBe(
        true
      )

      // Exhaust second sector & verify deduplicated EXHAUSTED alert (A9)
      const spin2 = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'erasure-test',
        idempotencyKey: randomUUID(),
        canonicalPhone: '+79000000040', // unblocked after erasure! (INV-4.5)
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      expect(spin2.ok).toBe(true)

      expect(
        handle.sqlite
          .prepare("SELECT id FROM telegram_deliveries WHERE event_type='EXHAUSTED'")
          .all()
      ).toHaveLength(1)
      const ex1 = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'erasure-test',
        idempotencyKey: randomUUID(),
        canonicalPhone: '+79000000041',
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      const ex2 = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'erasure-test',
        idempotencyKey: randomUUID(),
        canonicalPhone: '+79000000042',
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      expect(ex1.ok).toBe(false)
      expect(ex2.ok).toBe(false)
      const exhaustedAlerts = (
        handle.sqlite
          .prepare("SELECT COUNT(*) AS cnt FROM telegram_deliveries WHERE event_type = 'EXHAUSTED'")
          .get() as { cnt: number }
      ).cnt
      expect(exhaustedAlerts).toBe(1) // Deduplicated!

      // INV-3.5: Replenishing stock above threshold resets exhausted_alerted & low_stock_alerted
      const detail = loadAdminCampaignDetail(handle.sqlite, 'cmp-er')!
      detail.live.sectors[0]!.stockCap = 20
      const liveSave = applyCampaignPayloadLive(handle.sqlite, {
        campaignId: 'cmp-er',
        payload: detail.live,
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
        auditAction: 'CAMPAIGN_UPDATE_LIVE',
      })
      expect(liveSave.ok).toBe(true)
      const cmpAfterReplenish = handle.sqlite
        .prepare("SELECT exhausted_alerted FROM campaigns WHERE id = 'cmp-er'")
        .get() as { exhausted_alerted: number }
      expect(cmpAfterReplenish.exhausted_alerted).toBe(0)

      // A10: Telegram outbox retry behavior with stub fetch (503 -> 200 OK)
      let attemptCalls = 0
      const stubFetch = (async () => {
        attemptCalls += 1
        if (attemptCalls === 1) {
          return new Response(
            JSON.stringify({ description: 'Too Many Requests', parameters: { retry_after: 1 } }),
            {
              status: 429,
            }
          )
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }) as unknown as typeof fetch

      const poll = () =>
        processPendingTelegramDeliveries(handle.sqlite, {
          limit: 1,
          nowMs: Date.now() + 1000,
          botToken: 'stub-token',
          apiBaseUrl: 'http://stub.local',
          fetchFn: stubFetch,
        })
      const [firstPoll, overlap] = await Promise.all([poll(), poll()])
      expect(firstPoll.rescheduled).toBe(1)
      expect(overlap.processed).toBe(0)
      expect(attemptCalls).toBe(1)

      const secondPoll = await processPendingTelegramDeliveries(handle.sqlite, {
        limit: 10,
        nowMs: Date.now() + 10_000,
        botToken: 'stub-token',
        apiBaseUrl: 'http://stub.local',
        fetchFn: stubFetch,
      })
      expect(secondPoll.sent).toBeGreaterThanOrEqual(1)
    } finally {
      handle.sqlite.close()
    }
  })

  it('supports Cyrillic case-insensitive search, rejects past expiry extension, and scopes Telegram retries by leadId', async () => {
    const handle = setupTestDb()
    try {
      seedActiveCampaign(handle, {
        id: 'cmp-cyr',
        slug: 'cyr-test',
        sectors: [
          { id: 'sec-cyr-1', shortLabel: 'Массаж', weight: 100, stockCap: null },
          { id: 'sec-cyr-2', shortLabel: '1 500 ₽', weight: 100, stockCap: null },
        ],
      })

      const s1 = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'cyr-test',
        idempotencyKey: 'cyr-key-0000000001',
        canonicalPhone: '+79161112233',
        displayName: 'Анна Соколова',
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      expect(s1.ok).toBe(true)
      if (!s1.ok) return

      const s2 = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'cyr-test',
        idempotencyKey: 'cyr-key-0000000002',
        canonicalPhone: '+79161112244',
        displayName: 'Елена Петрова',
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      expect(s2.ok).toBe(true)
      if (!s2.ok) return

      // Cyrillic case-insensitive search finds uppercase 'Анна Соколова' via lowercase 'анна'
      const byName = queryLeads(handle.sqlite, { search: 'анна' })
      expect(byName.total).toBe(1)
      expect(byName.items[0]?.customerName).toBe('Анна Соколова')

      // Past date extension is rejected
      const pastExtend = extendEntitlementAtomic(handle.sqlite, {
        entitlementId: s1.entitlement.id,
        newExpiresDate: '2020-01-01',
        reason: 'Ошибка',
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
        nowMs: Date.UTC(2026, 11, 7, 10, 0, 0),
      })
      expect(pastExtend.ok).toBe(false)

      // Lead-scoped Telegram retry processes only the requested lead
      const lead1Id = (
        handle.sqlite
          .prepare('SELECT lead_id FROM entitlements WHERE id = ?')
          .get(s1.entitlement.id) as { lead_id: string }
      ).lead_id
      const lead2Id = (
        handle.sqlite
          .prepare('SELECT lead_id FROM entitlements WHERE id = ?')
          .get(s2.entitlement.id) as { lead_id: string }
      ).lead_id

      enqueueTelegramDeliveries(handle.sqlite, {
        eventType: 'LEAD_WON',
        chatIds: ['-100123456'],
        payloadText: 'Retry target',
        leadId: lead2Id,
        campaignId: 'cmp-cyr',
      })

      const pending = processPendingTelegramDeliveries(handle.sqlite, {
        limit: 10,
        leadId: lead2Id,
        botToken: 'stub-token',
        apiBaseUrl: 'http://stub.local',
        fetchFn: (async () =>
          new Response(JSON.stringify({ ok: true }), { status: 200 })) as unknown as typeof fetch,
      })
      expect(isSendingLeadNotification(lead2Id)).toBe(true)
      expect((await pending).sent).toBe(2)
      expect(isSendingLeadNotification(lead2Id)).toBe(false)

      const lead1Pending = handle.sqlite
        .prepare(
          "SELECT COUNT(*) AS cnt FROM telegram_deliveries WHERE lead_id = ? AND status = 'PENDING'"
        )
        .get(lead1Id) as { cnt: number }
      expect(lead1Pending.cnt).toBe(1)
    } finally {
      handle.sqlite.close()
    }
  })

  it('reminders on the certificate: an earlier consent can only be withdrawn, with the recovery cookie', () => {
    const handle = setupTestDb()
    try {
      seedActiveCampaign(handle, {
        sectors: [{ id: 'r-any', shortLabel: '1 000 ₽', weight: 1, stockCap: null }],
      })
      const res = executeAtomicSpin(handle.sqlite, {
        campaignSlug: 'bellarti-test',
        idempotencyKey: randomUUID(),
        canonicalPhone: '+79000001101',
        displayName: 'Тест',
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Vitest',
      })
      if (!res.ok) throw new Error('spin failed')
      expect(res.entitlement.remindersEnabled).toBe(false)
      const secret = res.recoverySecret!
      const lead = () =>
        handle.sqlite
          .prepare('SELECT marketing_consent, consent_snapshot_json FROM leads WHERE opaque_id = ?')
          .get(res.leadOpaqueId) as { marketing_consent: number; consent_snapshot_json: string }
      // The page asks no reminder consent, so the proof names none.
      const issued = JSON.parse(lead().consent_snapshot_json)
      expect(issued.marketingAccepted).toBe(false)
      expect(issued.marketingConsentText).toBeUndefined()
      expect(issued.advertisingConsentUrl).toBeUndefined()

      // A consent given while the page still offered reminders.
      handle.sqlite
        .prepare(
          "UPDATE leads SET marketing_consent = 1, consent_snapshot_json = json_set(consent_snapshot_json, '$.marketingAccepted', json('true')) WHERE opaque_id = ?"
        )
        .run(res.leadOpaqueId)
      const withdraw = (input: {
        recoverySecret?: string
        entitlementId?: string
        nowMs?: number
      }) =>
        withdrawReminderConsent(handle.sqlite, {
          slug: 'bellarti-test',
          entitlementId: res.entitlement.id,
          recoverySecret: secret,
          ...input,
        })

      // A wrong cookie, another certificate or an expired cookie change nothing.
      expect(withdraw({ recoverySecret: 'x'.repeat(32) })).toEqual({ ok: false, reason: 'REVOKED' })
      expect(withdraw({ entitlementId: randomUUID() })).toEqual({ ok: false, reason: 'REVOKED' })
      const expires = handle.sqlite
        .prepare('SELECT recovery_expires_at_ms FROM entitlements')
        .pluck()
        .get() as number
      expect(withdraw({ nowMs: expires })).toEqual({ ok: false, reason: 'REVOKED' })
      expect(lead().marketing_consent).toBe(1)

      expect(withdraw({})).toEqual({ ok: true })
      const withdrawn = JSON.parse(lead().consent_snapshot_json)
      expect(lead().marketing_consent).toBe(0)
      expect(withdrawn.marketingAccepted).toBe(false)
      expect(typeof withdrawn.marketingWithdrawnAtMs).toBe('number')
      // The original PDn proof stays untouched.
      expect(withdrawn.pdnAccepted).toBe(true)
      // A repeated withdrawal is a no-op and writes no second audit line.
      expect(withdraw({})).toEqual({ ok: true })
      const actions = handle.sqlite
        .prepare("SELECT action FROM audit_logs WHERE action LIKE 'MARKETING_CONSENT_%'")
        .pluck()
        .all()
      expect(actions).toEqual(['MARKETING_CONSENT_WITHDRAWN'])
    } finally {
      handle.sqlite.close()
    }
  })
})
