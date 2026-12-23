import { expect, it, vi } from 'vitest'
import { executeAtomicSpin } from '../../server/utils/spin-engine'
import { listAdminCampaigns } from '../../server/utils/campaign-list'
import { readAnalyticsOverview } from '../../server/utils/analytics-overview'
import { readCohorts } from '../../server/utils/cohorts'
import {
  checkRedeemLookupRateLimit,
  REDEEM_LOOKUPS_PER_10_MIN_PER_STAFF,
  resetRateLimitersForTest,
} from '../../server/utils/rate-limit'
import { lookupCertificates, recordLookupAccess } from '../../server/utils/redeem-lookup'
import { queryLeads } from '../../server/utils/leads-query'
import { exportLeads } from '../../server/utils/leads-export'
import { getErasurePreview } from '../../server/utils/erasure-preview'
import { redeemEntitlementAtomic } from '../../server/utils/entitlement-service'
import {
  enqueueTelegramDeliveries,
  processPendingTelegramDeliveries,
} from '../../server/utils/telegram-outbox'
import { leadFilters, updateClinicSettingsSchema } from '../../shared/schemas/admin'
import { DAY_MS, mskDateEndInclusiveMs, mskDateStartMs } from '../../shared/domain/msk'
import { createTestDb, seedActiveCampaign } from './campaign-fixture'

it('counts failed clinic notifications once per lead in the current selection', () => {
  const h = createTestDb(':memory:')
  try {
    seedActiveCampaign(h, { id: 'desk', slug: 'desk' })
    h.sqlite.exec(`
      INSERT INTO leads(id,opaque_id,campaign_id,canonical_phone,display_name,custom_fields_json,follow_up_status,attribution_json,consent_snapshot_json,marketing_consent,created_at_ms)
      VALUES ('l','guest','desk','+79000012345','','{}','NEW','{}','{}',0,1700000000000);
      INSERT INTO entitlements(id,lead_id,campaign_id,sector_id,idempotency_key_hash,idempotency_expires_at_ms,opaque_lookup_token,code,code_mode,status,expires_at_ms,terms_snapshot_json,created_at_ms)
      VALUES ('e','l','desk','desk-fall','key',1700000000010,'lookup','PROMO','STATIC','ISSUED',1700000000000,'{}',1700000000000);
    `)
    enqueueTelegramDeliveries(h.sqlite, {
      eventType: 'LEAD_WON',
      leadId: 'l',
      campaignId: 'desk',
      chatIds: ['-1001', '-1002'],
      payloadText: 'Test',
      nowMs: 1700000000000,
    })
    h.sqlite.exec(
      "UPDATE telegram_deliveries SET status='FAILED', last_error='raw provider response'"
    )
    const result = queryLeads(h.sqlite, { tgFailed: '1' })
    expect(result).toMatchObject({ total: 1, failedTelegramCount: 1 })
    expect(JSON.stringify(result)).not.toContain('raw provider response')
    for (const filters of [
      { search: 'missing' },
      { campaignId: 'other' },
      { followUpStatus: 'WON' as const },
    ]) {
      expect(queryLeads(h.sqlite, filters).failedTelegramCount).toBe(0)
    }
  } finally {
    h.sqlite.close()
  }
})

it('lists the guests still waiting for a booking and counts visits by source', () => {
  const h = createTestDb(':memory:')
  try {
    seedActiveCampaign(h, { id: 'desk', slug: 'desk' })
    const lead = h.sqlite
      .prepare(`INSERT INTO leads(id,opaque_id,campaign_id,canonical_phone,display_name,custom_fields_json,follow_up_status,attribution_json,consent_snapshot_json,marketing_consent,created_at_ms)
        VALUES (@id,'o-'||@id,'desk','+7900000000'||@n,'','{}',@stage,json_object('utmSource',@source),'{}',0,@now)`)
    const gift = h.sqlite
      .prepare(`INSERT INTO entitlements(id,lead_id,campaign_id,sector_id,idempotency_key_hash,idempotency_expires_at_ms,opaque_lookup_token,code,code_mode,status,redeemed_at_ms,expires_at_ms,terms_snapshot_json,created_at_ms)
        VALUES ('e-'||@id,@id,'desk','desk-fall',@id,@now+10,'t-'||@id,'PROMO','STATIC',@status,CASE @status WHEN 'REDEEMED' THEN @now END,@until,'{}',@now)`)
    const now = 1700000000000
    const guests = [
      ['new', 'NEW', 'ISSUED', 'vk'],
      ['called', 'CONTACTED', 'ISSUED', 'vk'],
      ['booked', 'BOOKED', 'ISSUED', 'vk'],
      ['came', 'NEW', 'REDEEMED', 'vk'],
      ['visited', 'WON', 'ISSUED', 'qr_clinic'],
      ['cancelled', 'NEW', 'VOIDED', 'qr_clinic'],
      ['late', 'NEW', 'ISSUED', 'qr_clinic'],
    ] as const
    guests.forEach(([id, stage, status, source], n) => {
      lead.run({ id, n, stage, source, now })
      gift.run({ id, status, now, until: id === 'late' ? now : Date.now() + 86_400_000 })
    })
    const open = queryLeads(h.sqlite, { followUpStatus: 'OPEN' })
    expect(open.items.map((item) => item.opaqueId).sort()).toEqual(['o-called', 'o-new'])
    const stats = readAnalyticsOverview(h.sqlite, {
      campaignId: 'desk',
      fromMs: null,
      toMs: null,
      nowMs: now + 1,
    })
    expect(stats.utmBreakdown).toMatchObject([
      { source: 'vk', spins: 4, visits: 1, redeemed: 1 },
      { source: 'qr_clinic', spins: 3, visits: 1, redeemed: 0 },
    ])
  } finally {
    h.sqlite.close()
  }
})

it('keeps active gifts ahead of long histories and requires a phone for an exact shared code', () => {
  const h = createTestDb(':memory:')
  try {
    seedActiveCampaign(h, { id: 'desk', slug: 'desk' })
    h.sqlite.exec(`
      WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<32)
      INSERT INTO leads(id,opaque_id,campaign_id,canonical_phone,display_name,custom_fields_json,follow_up_status,attribution_json,consent_snapshot_json,marketing_consent,created_at_ms)
      SELECT 'l'||n,'opaque-'||n,'desk',printf('+7900%03d4567',n),'','{}','NEW','{}','{}',0,1700000000000 FROM seq;
      INSERT INTO entitlements(id,lead_id,campaign_id,sector_id,idempotency_key_hash,idempotency_expires_at_ms,opaque_lookup_token,code,code_mode,status,expires_at_ms,terms_snapshot_json,created_at_ms)
      SELECT 'e'||id,id,'desk','desk-fall',id,1700000000010,'lookup'||id,'REMEGIFT | 2','STATIC','ISSUED',
        1700000000000 + CAST(substr(id,2) AS INTEGER),'{}',created_at_ms FROM leads;
    `)
    const lookup = (q: string, phone?: string) =>
      lookupCertificates(h.sqlite, { q, phone }, 1700000000031)
    expect(lookup('REMEGIFT')).toMatchObject({ requirePhoneForStaticCode: false, matches: [] })
    const code = 'remegift | 2'
    expect(lookup(code)).toMatchObject({ requirePhoneForStaticCode: true, matches: [] })
    expect(lookup(code, '00324567').matches).toMatchObject([{ entitlementId: 'el32' }])
    expect(lookup(code, 'X00324567').matches).toEqual([])
    expect(lookup('REME-X00324567').matches).toEqual([])
    expect(queryLeads(h.sqlite, { search: '%' }).total).toBe(0)
    expect(queryLeads(h.sqlite, { search: '_' }).total).toBe(0)
    expect(queryLeads(h.sqlite, { search: 'REME-X00324567' }).total).toBe(0)
    for (const answer of [lookup('4567'), lookup(code, '4567')]) {
      expect(answer.matches).toEqual([])
      expect('candidates' in answer && answer.candidates.slice(0, 3)).toMatchObject([
        { entitlementId: 'el31', status: 'ISSUED' },
        { entitlementId: 'el32', status: 'ISSUED' },
        { entitlementId: 'el30', status: 'EXPIRED' },
      ])
    }

    // A cut list says so: otherwise the desk would believe the certificate does not exist.
    expect(lookup('4567')).toMatchObject({ truncated: true, candidates: { length: 20 } })
    expect(lookup('00324567')).not.toHaveProperty('truncated')

    const ambiguous = lookup(code, '4567')
    expect('ambiguousIds' in ambiguous && ambiguous.ambiguousIds).toContain('el32')
    expect(
      lookupCertificates(h.sqlite, { q: code, phone: '4567', candidateId: 'el32' }, 1700000000031)
        .matches
    ).toEqual([])

    // The 20th row looks unique on screen, but has a twin in 32nd place.
    h.sqlite.exec(`UPDATE entitlements SET terms_snapshot_json = json_object('shortLabel',
      CASE WHEN id IN ('el13','el1') THEN 'Уход' ELSE id END)`)
    const page = lookup('4567')
    expect('ambiguousIds' in page && page.ambiguousIds).toEqual(['el13'])
    const select = (candidateId: string) =>
      lookupCertificates(h.sqlite, { q: '4567', candidateId }, 1700000000031).matches
    expect(select('el13')).toEqual([])
    expect(select('el1')).toEqual([])
    expect(select('el14')).toMatchObject([{ entitlementId: 'el14' }])
    expect(lookup(code, '00134567').matches).toMatchObject([{ entitlementId: 'el13' }])

    // A full card names the guest; each one opened is logged by id, a list of candidates is not.
    const actor = { id: 'u-rec', role: 'reception' }
    recordLookupAccess(h.sqlite, lookup('4567').matches, actor)
    recordLookupAccess(h.sqlite, lookup(code, '00324567').matches, actor)
    expect(
      h.sqlite
        .prepare(
          "SELECT category, action, actor_user_id, entity_id, diff_json FROM audit_logs WHERE action = 'REDEEM_LOOKUP_OPEN'"
        )
        .all()
    ).toEqual([
      {
        category: 'ACCESS',
        action: 'REDEEM_LOOKUP_OPEN',
        actor_user_id: 'u-rec',
        entity_id: 'el32',
        diff_json: null,
      },
    ])
    // An old shared code colliding with a unique one must not hide the latter.
    h.sqlite.exec("UPDATE entitlements SET code_mode='AUTO_GENERATED' WHERE id='el32'")
    expect(lookup(code, '00324567').matches).toMatchObject([{ entitlementId: 'el32' }])

    h.sqlite.exec("UPDATE entitlements SET code='Подарок' WHERE id='el31'")
    expect(lookup('подарок').requirePhoneForStaticCode).toBe(true)
    expect(lookup('подарок', '00314567').matches).toMatchObject([{ entitlementId: 'el31' }])

    const preview = () => getErasurePreview(h.sqlite, '+79000034567', 1700000000000).preview
    const before = preview()
    expect(before.activeEntitlementCount).toBe(1)
    h.sqlite.exec("UPDATE entitlements SET expires_at_ms=1700000000020 WHERE id='el3'")
    expect(preview().previewRevision).not.toBe(before.previewRevision)
    const time = vi
      .spyOn(Date, 'now')
      .mockImplementation(() => (h.sqlite.inTransaction ? 1700000000021 : 1700000000020))
    try {
      const attempt = redeemEntitlementAtomic(h.sqlite, {
        entitlementId: 'el3',
        actorUserId: 'u-rec',
        actorRole: 'reception',
      })
      expect(attempt).toMatchObject({ ok: false, code: 'ENTITLEMENT_EXPIRED' })
    } finally {
      time.mockRestore()
    }
  } finally {
    h.sqlite.close()
  }
})

it('refuses unknown export filters rather than widening the selection', () => {
  for (const input of [
    { status: 'INVALID' },
    { followUpStatus: 'BAD' },
    { visited: '0' },
    { state: 'ISSUED' },
    { dateBy: 'created' },
    { dateBy: 'redeemed', status: 'EXPIRED' },
    { from: '0000-01-01' },
    { to: '2026-02-29' },
    { from: ['2026-01-01', '2026-02-01'] },
    { from: '2026-12-02', to: '2026-12-01' },
  ]) {
    expect(leadFilters.safeParse(input).success).toBe(false)
  }
})

it('matches operations and both exports at the exact MSK boundaries, independently of issue date', () => {
  const h = createTestDb(':memory:')
  const { sqlite } = h
  try {
    seedActiveCampaign(h, { id: 'desk', slug: 'desk' })
    const day = '2026-12-01'
    const start = mskDateStartMs(day)
    const end = mskDateEndInclusiveMs(day)
    const add = (id: string, issued: number, redeemed: number | null, expiry = end + DAY_MS) => {
      sqlite
        .prepare(
          `
        INSERT INTO leads(id,opaque_id,campaign_id,display_name,custom_fields_json,follow_up_status,attribution_json,consent_snapshot_json,marketing_consent,created_at_ms)
        VALUES (?,?,'desk','','{}','NEW','{}','{}',0,?)
      `
        )
        .run(id, id, issued - 1)
      sqlite
        .prepare(
          `
        INSERT INTO entitlements(id,lead_id,campaign_id,sector_id,idempotency_key_hash,idempotency_expires_at_ms,opaque_lookup_token,code,code_mode,status,expires_at_ms,terms_snapshot_json,created_at_ms,redeemed_at_ms)
        VALUES (?,?,'desk','desk-fall',?,0,?,?,'STATIC',?,?,'{}',?,?)
      `
        )
        .run(
          id,
          id,
          id,
          id,
          id,
          redeemed === null ? 'ISSUED' : 'REDEEMED',
          expiry,
          issued,
          redeemed
        )
    }
    add('before', start - DAY_MS, start - 1)
    add('first', start - 1, start)
    add('last', start - DAY_MS, end)
    add('after', start, end + 1)
    add('active', end, null, end)
    const period = { campaignId: 'desk', from: day, to: day }
    const report = readAnalyticsOverview(sqlite, {
      campaignId: 'desk',
      fromMs: start,
      toMs: end,
      nowMs: end + 1,
    })
    expect(report.timeline.buckets).toEqual([{ fromYmd: day, issued: 2, redeemed: 2 }])
    expect(report.kpis.redeemed).toBe(1)
    expect(queryLeads(sqlite, period).items.map((item) => item.opaqueId)).toEqual([
      'active',
      'after',
    ])
    expect(
      queryLeads(sqlite, { ...period, dateBy: 'expires' }).items.map((item) => item.opaqueId)
    ).toEqual(['active'])
    const filters = leadFilters.parse({ ...period, dateBy: 'redeemed', pageSize: 1 })
    const page = queryLeads(sqlite, filters)
    expect(page.total).toBe(report.timeline.redeemedTotal)
    expect(page.items).toMatchObject([{ opaqueId: 'last', redeemedAtMsk: '01.12.2026, 23:59 МСК' }])
    const result = exportLeads(sqlite, filters)
    expect(result.filtered).toBe(true)
    expect(Array.from(result.rows, (row) => row[0])).toEqual(['last', 'first'])
    expect(exportLeads(sqlite, { page: 1 }).filtered).toBe(false)
    // One manual visit, one later redemption with both signals, and two earlier issues
    // redeemed on the selected day. The comparison follows the issue window.
    sqlite.exec("UPDATE leads SET follow_up_status='WON' WHERE id IN ('after','active')")
    const range = { campaignId: null, fromMs: start, toMs: end, nowMs: end + 1 }
    expect(readAnalyticsOverview(sqlite, range).campaignResults).toEqual([
      { campaignId: 'desk', issued: 2, visits: 2, redeemed: 1 },
    ])
    const visits = leadFilters.parse({ ...period, visited: '1' })
    expect(queryLeads(sqlite, visits).total).toBe(2)
    expect(Array.from(exportLeads(sqlite, visits).rows, (row) => row[0])).toEqual([
      'active',
      'after',
    ])
    sqlite.exec("UPDATE leads SET follow_up_status='CONTACTED' WHERE follow_up_status='WON'")
    expect(readAnalyticsOverview(sqlite, range).campaignResults[0]?.visits).toBe(1)
    expect(queryLeads(sqlite, visits).items.map((lead) => lead.opaqueId)).toEqual(['after'])
    expect(exportLeads(sqlite, { visited: '1' }).filtered).toBe(true)
    const long = readAnalyticsOverview(sqlite, {
      campaignId: null,
      fromMs: mskDateStartMs('0100-01-01'),
      toMs: null,
      nowMs: end + 730 * DAY_MS,
    })
    expect(long.timeline).toMatchObject({ truncated: true, unit: 'week', redeemedTotal: 4 })
    expect(long.timeline.buckets).toHaveLength(52)
    expect(long.timeline.buckets.every((bucket) => !bucket.issued && !bucket.redeemed)).toBe(true)
  } finally {
    sqlite.close()
  }
})

it('deduplicates recipients and rechecks the chat list between sends, including legacy queued rows', async () => {
  const { sqlite } = createTestDb(':memory:')
  try {
    const ids = ['-10010010', ' @StaffChannel ', '@staffchannel']
    const chats = updateClinicSettingsSchema.parse({
      revision: 1,
      telegramChatIds: ids,
    }).telegramChatIds
    expect(chats).toEqual(['-10010010', '@staffchannel'])
    sqlite.prepare('UPDATE clinic_settings SET telegram_chat_ids_json=?').run(JSON.stringify(chats))
    const queued = enqueueTelegramDeliveries(sqlite, {
      eventType: 'LOW_STOCK',
      chatIds: ids,
      payloadText: 'example',
    })
    expect(queued).toHaveLength(2)
    const sent: string[] = []
    const result = await processPendingTelegramDeliveries(sqlite, {
      botToken: 'synthetic',
      fetchFn: async (_, init) => {
        sent.push(JSON.parse(String(init?.body)).chat_id)
        sqlite
          .prepare('UPDATE clinic_settings SET telegram_chat_ids_json=?')
          .run(JSON.stringify(sent))
        return new Response('not telegram')
      },
    })
    expect(sent).toHaveLength(1)
    expect(result).toMatchObject({ sent: 0, rescheduled: 1 })
    expect(
      sqlite
        .prepare("SELECT payload_text FROM telegram_deliveries WHERE status='CANCELLED'")
        .pluck()
        .all()
    ).toEqual(['[CANCELLED]'])
  } finally {
    sqlite.close()
  }
})

it('stops one staff account paging through phone suffixes, not the rest of the desk', () => {
  resetRateLimitersForTest()
  const start = 1_700_000_000_000
  for (let i = 0; i < REDEEM_LOOKUPS_PER_10_MIN_PER_STAFF; i++) {
    expect(checkRedeemLookupRateLimit('desk-a', start + i).allowed).toBe(true)
  }
  expect(checkRedeemLookupRateLimit('desk-a', start + 200)).toMatchObject({ allowed: false })
  expect(checkRedeemLookupRateLimit('desk-b', start + 200).allowed).toBe(true)
  expect(checkRedeemLookupRateLimit('desk-a', start + 10 * 60 * 1000 + 1).allowed).toBe(true)
  resetRateLimitersForTest()
})

it('paginates 100 campaigns and 10,000 leads in three reads, using indexed aggregates', () => {
  const h = createTestDb(':memory:')
  try {
    for (let i = 1; i <= 100; i++) seedActiveCampaign(h, { id: 'c' + i, slug: 'test-' + i })
    h.sqlite.exec(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<10000)
        INSERT INTO leads(id,opaque_id,campaign_id,canonical_phone,display_name,custom_fields_json,follow_up_status,attribution_json,consent_snapshot_json,marketing_consent,created_at_ms)
        SELECT 'lead-'||n,'opaque-'||n,'c'||(1+(n-1)%100),printf('+790000%05d',n),'','{}','NEW',
          json_object('utmSource', CASE WHEN n<=1000 THEN 'Telegram' ELSE 'PRIVATE-'||n END,'deviceType','mobile'),
          '{}',0,1700000000000 FROM seq;
        INSERT INTO entitlements(id,lead_id,campaign_id,sector_id,idempotency_key_hash,idempotency_expires_at_ms,opaque_lookup_token,code,code_mode,status,expires_at_ms,terms_snapshot_json,created_at_ms)
        SELECT 'e'||id,id,campaign_id,campaign_id||'-fall',id,1700000000010,'lookup'||id,'REME-'||id,'AUTO_GENERATED','ISSUED',1900000000000,'{}',created_at_ms FROM leads;
        INSERT INTO journeys(id,campaign_id,mode,started_ms,issued_ms,lead_id)
        SELECT 'j'||id,campaign_id,'form_first',created_at_ms,created_at_ms,id FROM leads;
        ANALYZE;`)
    const spy = vi.spyOn(h.sqlite, 'prepare')
    const { campaigns: list, total, totalPages } = listAdminCampaigns(h.sqlite, { page: 2 })
    expect(spy).toHaveBeenCalledTimes(3)
    const pageSql = spy.mock.calls[1]![0]
    expect(list.every((c) => c.spinsCount === 100)).toBe(true)
    expect(list.every((c) => c.hasDuplicateName)).toBe(true)
    expect(total).toBe(100)
    expect(totalPages).toBe(5)
    expect(list).toHaveLength(20)
    expect(list[0]).not.toHaveProperty('editor')
    expect(list.every((c) => c.live.sectors.length === 2)).toBe(true)
    expect(
      listAdminCampaigns(h.sqlite, { page: 1 }).campaigns.some((c) =>
        list.some((other) => c.id === other.id)
      )
    ).toBe(false)
    h.sqlite.prepare("UPDATE campaigns SET name='Весенняя акция' WHERE id='c98'").run()
    expect(listAdminCampaigns(h.sqlite, { q: 'ВЕСЕННЯЯ' }).campaigns).toMatchObject([
      { id: 'c98', hasDuplicateName: false },
    ])
    expect(listAdminCampaigns(h.sqlite, { status: 'ARCHIVED' }).campaigns).toHaveLength(0)
    expect(listAdminCampaigns(h.sqlite, { q: 'test-99', page: 3 })).toMatchObject({
      total: 1,
      page: 1,
      counts: { ALL: 1, ACTIVE: 1 },
    })
    spy.mockClear()
    const window = { fromMs: 1699999999999, toMs: 1700000000001, nowMs: 1700000000001 }
    const stats = readAnalyticsOverview(h.sqlite, { ...window, campaignId: 'c1' })
    const queryFor = (table: string) =>
      spy.mock.calls.map(([sql]) => sql).find((sql) => sql.includes('FROM ' + table))!
    const cohortSql = queryFor('journeys j')
    const issuedSql = queryFor('entitlements e')
    expect(stats.kpis).toMatchObject({ views: 100, issued: 100, cohortIssued: 100 })
    expect(stats.campaignResults).toEqual([])
    expect(stats.utmBreakdown).toHaveLength(2)
    expect(JSON.stringify(stats)).not.toContain('PRIVATE-')
    const all = readAnalyticsOverview(h.sqlite, { ...window, campaignId: null })
    expect(all.kpis).toMatchObject({ views: 10000, issued: 10000, cohortIssued: 10000 })
    expect(all.campaignResults).toHaveLength(100)
    expect(all.campaignResults.every((c) => c.issued === 100 && c.visits === 0)).toBe(true)
    expect(all.utmBreakdown).toHaveLength(2)
    spy.mockRestore()

    function plan(sql: string, ...params: unknown[]) {
      const rows = h.sqlite.prepare('EXPLAIN QUERY PLAN ' + sql).all(...params) as {
        detail: string
      }[]
      return rows.map((r) => r.detail).join('\n')
    }
    const listing = plan(pageSql, { status: 'ALL', q: '', pageSize: 20, offset: 20 })
    expect(listing).toContain('entitlements_campaign_period')
    expect(listing).toContain('outbox_failed_campaign')
    expect(plan(issuedSql, window.nowMs, 'c1', window.fromMs, window.toMs)).toContain(
      'entitlements_campaign_period'
    )
    expect(
      plan(cohortSql, {
        campaign: 'c1',
        from: window.fromMs,
        to: window.toMs,
        mature: 0,
        window: 1,
      })
    ).toContain('journeys_campaign_period')
  } finally {
    h.sqlite.close()
  }
})

it('records policy editions on the first issue and indexes outbox retention', () => {
  const handle = createTestDb(':memory:')
  try {
    const { sqlite } = handle
    expect(
      sqlite
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_tg_outbox_retention'"
        )
        .get()
    ).toBeTruthy()
    seedActiveCampaign(handle)
    const spin = executeAtomicSpin(sqlite, {
      campaignSlug: 'bellarti-test',
      idempotencyKey: 'initial-policy-editions-001',
      canonicalPhone: '+79165550099',
      pdnConsent: true,
      clientIp: '127.0.0.1',
      userAgent: 'vitest',
    })
    expect(spin.ok).toBe(true)
    expect(sqlite.prepare('SELECT count(*) FROM policy_editions').pluck().get()).toBeGreaterThan(0)
  } finally {
    handle.sqlite.close()
  }
})

it('adds up the least the clinic has billed on redeemed certificates', () => {
  const h = createTestDb(':memory:')
  try {
    seedActiveCampaign(h, { id: 'desk', slug: 'desk' })
    const now = Date.UTC(2026, 11, 23, 9)
    const issue = (id: string, status: string, terms: object) => {
      h.sqlite
        .prepare(
          "INSERT INTO leads(id,opaque_id,campaign_id,attribution_json,consent_snapshot_json,marketing_consent,created_at_ms) VALUES (?,?,'desk','{}','{}',0,?)"
        )
        .run(id, id, now)
      h.sqlite
        .prepare(
          "INSERT INTO entitlements(id,lead_id,campaign_id,sector_id,idempotency_key_hash,idempotency_expires_at_ms,opaque_lookup_token,code,code_mode,status,redeemed_at_ms,expires_at_ms,terms_snapshot_json,created_at_ms) VALUES (?,?,'desk','desk-fall',?,?,?,'PROMO','STATIC',?,?,?,?,?)"
        )
        .run(
          'e-' + id,
          id,
          id,
          now,
          't-' + id,
          status,
          status === 'REDEEMED' ? now : null,
          now + DAY_MS,
          JSON.stringify(terms),
          now
        )
      h.sqlite
        .prepare(
          "INSERT INTO journeys(id,campaign_id,mode,started_ms,issued_ms,lead_id) VALUES (?,'desk','form_first',?,?,?)"
        )
        .run('j-' + id, now, now, id)
    }
    issue('roubles', 'REDEEMED', { minCheckRub: 18_000, amountRub: 6_000 })
    issue('percent', 'REDEEMED', { minCheckRub: 20_000, percent: 10 })
    issue('capped', 'REDEEMED', { minCheckRub: 100_000, percent: 20, maxDiscountRub: 5_000 })
    issue('gift', 'REDEEMED', { minCheckRub: null, giftName: 'Массаж' })
    issue('covered', 'REDEEMED', { minCheckRub: 1_000, amountRub: 2_000 })
    issue('no-minimum', 'REDEEMED', { minCheckRub: 0, amountRub: 1_000 })
    issue('not-yet', 'ISSUED', { minCheckRub: 50_000, amountRub: 1_000 })
    expect(
      readCohorts(h.sqlite, { campaignId: null, fromMs: null, toMs: null, nowMs: now }).kpis
    ).toMatchObject({ cohortRedeemed: 6, billed: 4, billsRub: 12_000 + 18_000 + 95_000 })
  } finally {
    h.sqlite.close()
  }
})
