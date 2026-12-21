import { expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { minimumRetentionDays, mskDateStartMs } from '../../shared/domain/msk'
import { campaignEditorPayloadSchema } from '../../shared/schemas/campaign'
import { retentionConflict } from '../../server/utils/retention'
import { executeAtomicSpin } from '../../server/utils/spin-engine'
import { extendEntitlementAtomic } from '../../server/utils/entitlement-service'
import { changeCampaignState } from '../../server/utils/campaign-lifecycle'
import {
  applyCampaignPayloadLive,
  loadAdminCampaignDetail,
  validateCampaignAgainstDb,
} from '../../server/utils/campaign-service'
import { listAdminCampaigns } from '../../server/utils/campaign-list'
import { activeCampaign } from '../../server/utils/public-campaign'
import { lookupCertificates } from '../../server/utils/redeem-lookup'
import { createTestDb, seedActiveCampaign } from './campaign-fixture'

it('prevents a clinic cooldown longer than data retention', () => {
  const h = createTestDb(':memory:')
  const db = h.sqlite
  try {
    seedActiveCampaign(h, { cooldownMode: 'CLINIC_COOLDOWN_DAYS', cooldownDays: 180 })
    db.exec('UPDATE clinic_settings SET data_retention_days=90')
    expect(retentionConflict(db, 90)).toContain('пауза')
    expect(retentionConflict(db, 180)).toBeNull()
    const payload = loadAdminCampaignDetail(db, 'cmp-1')!.editor
    expect(validateCampaignAgainstDb(db, 'cmp-1', payload).issues).toContainEqual(
      expect.objectContaining({ code: 'COOLDOWN_OUTLIVES_RETENTION' })
    )
  } finally {
    db.close()
  }
})

it('routes past an active offer whose validity exceeds retention', () => {
  const h = createTestDb(':memory:')
  try {
    seedActiveCampaign(h)
    seedActiveCampaign(h, { id: 'latest', slug: 'latest' })
    h.sqlite.exec("UPDATE campaigns SET published_at_ms=published_at_ms+1000 WHERE id='latest'")
    expect(activeCampaign(h.sqlite)).toEqual({ slug: 'latest' })
    h.sqlite.exec(
      "UPDATE clinic_settings SET data_retention_days=30; UPDATE campaigns SET validity_relative_days=90 WHERE id='latest'"
    )
    expect(activeCampaign(h.sqlite)).toEqual({ slug: 'bellarti-test' })
    h.sqlite.exec("UPDATE campaigns SET status='PAUSED' WHERE id='cmp-1'")
    expect(activeCampaign(h.sqlite)).toBeNull()
  } finally {
    h.sqlite.close()
  }
})

const staff = { user: { id: 'u-admin', role: 'admin_marketer' } }

it('keeps the issued nominal, audience and limits intact across publication, draft edits and closure', () => {
  const h = createTestDb(':memory:')
  const db = h.sqlite
  try {
    seedActiveCampaign(h, {
      sectors: [
        { id: 'main', shortLabel: 'Бонус', weight: 1, stockCap: null },
        { id: 'other', shortLabel: 'Уход', weight: 1, stockCap: null },
        { id: 'later', shortLabel: 'Плюс', weight: 1, stockCap: null },
      ],
    })
    db.prepare('UPDATE campaign_sectors SET prize_payload_json=?, offer_rules_json=?').run(
      JSON.stringify({ amountRub: 1200.75 }),
      JSON.stringify({
        minCheckRub: 5000,
        patientEligibility: 'NEW_ONLY',
        transferability: 'TRANSFERABLE',
      })
    )
    const before = loadAdminCampaignDetail(db, 'cmp-1')!.editor
    const issued = executeAtomicSpin(db, {
      campaignSlug: 'bellarti-test',
      idempotencyKey: randomUUID(),
      canonicalPhone: '+79000001448',
      pdnConsent: true,
      clientIp: '127.0.0.1',
      userAgent: 'test',
    })
    if (!issued.ok) throw Error(issued.message)
    const expected = {
      benefitLabel: 'Скидка 1 200,75 ₽',
      minCheckRub: 5000,
      patientEligibility: 'NEW_ONLY',
      transferability: 'TRANSFERABLE',
    }
    expect(issued.entitlement).toMatchObject(expected)
    before.sectors = before.sectors.filter((s) => s.id !== issued.winningSectorId)
    db.prepare('UPDATE campaigns SET pending_draft_json=?').run(JSON.stringify(before))
    const current = loadAdminCampaignDetail(db, 'cmp-1')!
    expect(current.hasPendingDraft).toBe(true)
    expect(current.editor.sectors.at(-1)).toMatchObject({
      id: issued.winningSectorId,
      status: 'ARCHIVED',
      issuedCount: 1,
    })
    expect(
      applyCampaignPayloadLive(db, {
        campaignId: 'cmp-1',
        payload: current.editor,
        actorUserId: staff.user.id,
        actorRole: staff.user.role,
        auditAction: 'CAMPAIGN_UPDATE_LIVE',
      })
    ).toMatchObject({ ok: true })
    expect(lookupCertificates(db, { q: issued.entitlement.code }).matches[0]).toMatchObject(
      expected
    )
    const end = mskDateStartMs('2028-04-06') - 1
    db.prepare('UPDATE campaigns SET redemption_hard_cutoff_date=?,pending_draft_json=?').run(
      '2028-04-05',
      JSON.stringify(before)
    )
    expect(listAdminCampaigns(db, {}, end).campaigns[0]?.issuanceWindow).toBe('open')
    expect(listAdminCampaigns(db, {}, end + 1).campaigns[0]).toMatchObject({
      issuanceWindow: 'ended',
      hasPendingDraft: true,
    })
  } finally {
    db.close()
  }
})

it('protects the final MSK day on publication, issue, extension and changes to retention', () => {
  const h = createTestDb(':memory:')
  const db = h.sqlite
  try {
    seedActiveCampaign(h)
    const now = mskDateStartMs('2028-01-01') + 14 * 3_600_000
    const spin = () =>
      executeAtomicSpin(
        db,
        {
          campaignSlug: 'bellarti-test',
          idempotencyKey: randomUUID(),
          canonicalPhone: '+79000001443',
          pdnConsent: true,
          clientIp: '127.0.0.1',
          userAgent: 'Vitest',
        },
        { nowMs: now }
      )
    db.exec('UPDATE campaigns SET validity_relative_days=30')
    db.exec('UPDATE clinic_settings SET data_retention_days=30')
    const payload = loadAdminCampaignDetail(db, 'cmp-1')!.editor
    expect(validateCampaignAgainstDb(db, 'cmp-1', payload).issues).toContainEqual(
      expect.objectContaining({ code: 'CERTIFICATE_OUTLIVES_RETENTION' })
    )
    expect(retentionConflict(db, 30, now)).toContain('акции')
    expect(retentionConflict(db, 31, now)).toBeNull()
    expect(spin()).toMatchObject({ ok: false, code: 'CAMPAIGN_PAUSED' })
    expect(db.prepare('SELECT count(*) FROM leads').pluck().get()).toBe(0)
    expect(minimumRetentionDays({ ...payload, redemptionHardCutoffDate: '2028-01-30' }, now)).toBe(
      30
    )
    expect(
      minimumRetentionDays(
        { ...payload, validityMode: 'FIXED_DATE', validityFixedDate: '2028-01-31' },
        now
      )
    ).toBe(31)
    db.exec('UPDATE clinic_settings SET data_retention_days=31')
    const issued = spin()
    if (!issued.ok) throw new Error(issued.code)
    db.exec("UPDATE campaigns SET status='ENDED'")
    expect(retentionConflict(db, 30, now)).toContain('действующие сертификаты')
    db.prepare("UPDATE entitlements SET status='REDEEMED',redeemed_at_ms=?").run(now)
    expect(retentionConflict(db, 30, now)).toContain('действующие сертификаты')
    db.exec("UPDATE entitlements SET status='ISSUED',redeemed_at_ms=NULL")
    expect(
      extendEntitlementAtomic(db, {
        entitlementId: issued.entitlement.id,
        actorUserId: staff.user.id,
        actorRole: staff.user.role,
        nowMs: now,
        newExpiresDate: '2028-02-01',
        reason: 'По просьбе гостя',
      })
    ).toMatchObject({ ok: false, code: 'CERTIFICATE_OUTLIVES_RETENTION' })
  } finally {
    db.close()
  }
})

it('round-trips a long offer and keeps an unfinished discount blank until publication', () => {
  const h = createTestDb(':memory:')
  const { sqlite } = h
  try {
    seedActiveCampaign(h)
    sqlite.exec("UPDATE campaigns SET status='DRAFT',published_at_ms=NULL")
    const read = () => loadAdminCampaignDetail(sqlite, 'cmp-1')!.editor
    const payload = read()
    expect(
      campaignEditorPayloadSchema.safeParse({ ...payload, startsAtDate: '2030-02-30' }).success
    ).toBe(false)
    expect(
      campaignEditorPayloadSchema.safeParse({
        ...payload,
        form: { fields: [...payload.form.fields, payload.form.fields[0]] },
      }).success
    ).toBe(false)
    const save = (publish = false) =>
      applyCampaignPayloadLive(sqlite, {
        campaignId: 'cmp-1',
        payload,
        actorUserId: staff.user.id,
        actorRole: staff.user.role,
        auditAction: publish ? 'CAMPAIGN_PUBLISH' : 'CAMPAIGN_SAVE_DRAFT',
        nextStatus: publish ? 'ACTIVE' : 'DRAFT',
      })
    const prize = payload.sectors[0]!
    const description = 'Уход с консультацией '.repeat(10).slice(0, 200).trim()
    Object.assign(prize, {
      fullTitle: description,
      serviceLine: '',
      featured: true,
      prizeType: 'PERCENT_DISCOUNT',
      prizeValue: '',
      maxDiscountRub: 5_000_000,
    })
    expect(save()).toEqual({ ok: true })
    expect(read().sectors[0]).toMatchObject({
      fullTitle: description,
      serviceLine: '',
      featured: true,
      prizeValue: '',
      maxDiscountRub: 5_000_000,
    })
    expect(save(true)).toMatchObject({ ok: false })
    prize.prizeValue = '10.5'
    expect(save()).toMatchObject({ ok: false })
    expect(save(true)).toMatchObject({ ok: false })
    prize.prizeType = 'FIXED_DISCOUNT'
    prize.prizeValue = '1000001'
    expect(save(true)).toMatchObject({ ok: false })
    prize.prizeType = 'PERCENT_DISCOUNT'
    prize.prizeValue = '12'
    expect(save(true)).toMatchObject({ ok: false })
    prize.shortLabel = '−12%'
    expect(save(true)).toEqual({ ok: true })
    expect(read().sectors[0]).toMatchObject({
      fullTitle: description,
      serviceLine: '',
      featured: true,
      prizeValue: '12',
      maxDiscountRub: 5_000_000,
    })
  } finally {
    sqlite.close()
  }
})

it('keeps paused campaigns in the archive until explicitly resumed, even across retries', () => {
  const h = createTestDb(':memory:')
  const { sqlite } = h
  try {
    seedActiveCampaign(h)
    const act = (command: Parameters<typeof changeCampaignState>[2]) =>
      changeCampaignState(sqlite, 'cmp-1', command, staff)
    expect(act('archive')).toMatchObject({ error: { code: 'CANNOT_ARCHIVE_ACTIVE' } })
    expect(act('pause')).toMatchObject({ campaign: { status: 'PAUSED' } })
    const archived = act('archive')
    expect(archived).toMatchObject({ campaign: { status: 'PAUSED', isArchived: true } })
    expect(act('archive')).toEqual(archived)
    expect(listAdminCampaigns(sqlite).total).toBe(0)
    expect(act('resume')).toMatchObject({ campaign: { status: 'ACTIVE', isArchived: false } })
    expect(listAdminCampaigns(sqlite, { status: 'ACTIVE' }).total).toBe(1)
    expect(act('resume')).toMatchObject({ error: { statusCode: 409 } })
    expect(
      sqlite
        .prepare("SELECT count(*) FROM audit_logs WHERE action='CAMPAIGN_ARCHIVE'")
        .pluck()
        .get()
    ).toBe(1)

    // A failed audit write must leave the published offer and its revision intact.
    const before = loadAdminCampaignDetail(sqlite, 'cmp-1')
    sqlite.exec(
      "CREATE TEMP TRIGGER stop_end BEFORE INSERT ON audit_logs BEGIN SELECT RAISE(ABORT,'audit offline'); END"
    )
    expect(() => act('end')).toThrow('audit offline')
    expect(loadAdminCampaignDetail(sqlite, 'cmp-1')).toEqual(before)
  } finally {
    sqlite.close()
  }
})

it('brings an archived draft back into the active list when publishing it', () => {
  const h = createTestDb(':memory:')
  const { sqlite } = h
  try {
    seedActiveCampaign(h)
    sqlite.exec("UPDATE campaigns SET status='DRAFT',published_at_ms=NULL,is_archived=1")
    const draft = loadAdminCampaignDetail(sqlite, 'cmp-1')!.editor
    const result = applyCampaignPayloadLive(sqlite, {
      campaignId: 'cmp-1',
      payload: draft,
      actorUserId: staff.user.id,
      actorRole: staff.user.role,
      auditAction: 'CAMPAIGN_PUBLISH',
      nextStatus: 'ACTIVE',
    })
    expect(result).toEqual({ ok: true })
    expect(listAdminCampaigns(sqlite, { status: 'ACTIVE' }).campaigns).toHaveLength(1)
  } finally {
    sqlite.close()
  }
})
