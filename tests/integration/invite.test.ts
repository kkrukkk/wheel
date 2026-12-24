import { expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { DAY_MS, formatMskDateYmd } from '../../shared/domain/msk'
import {
  applyCampaignPayloadLive,
  loadAdminCampaignDetail,
  publishedEvent,
} from '../../server/utils/campaign-service'
import {
  buildPublicCampaignDTO,
  getClinicSettingsRow,
  type DbCampaignRow,
  type DbSectorRow,
} from '../../server/utils/campaign-mapper'
import { listAdminCampaigns } from '../../server/utils/campaign-list'
import { redeemEntitlementAtomic } from '../../server/utils/entitlement-service'
import { lookupCertificates } from '../../server/utils/redeem-lookup'
import { retentionConflict } from '../../server/utils/retention'
import { executeAtomicSpin } from '../../server/utils/spin-engine'
import type { AppearanceConfig, InviteEvent } from '../../shared/schemas/campaign'
import { createTestDb, seedActiveCampaign } from './campaign-fixture'

const day = (days: number) => formatMskDateYmd(Date.now() + days * DAY_MS)

function setup(cap: number | null = 3) {
  const handle = createTestDb(':memory:')
  const { sqlite } = handle
  seedActiveCampaign(handle, {
    id: 'party',
    slug: 'party',
    sectors: [{ id: 'ritual', shortLabel: '2 500 ₽', weight: 7, stockCap: cap }],
  })
  const row = () =>
    sqlite.prepare("SELECT * FROM campaigns WHERE id='party'").get() as DbCampaignRow
  return {
    handle,
    sqlite,
    row,
    publish(appearance: Partial<AppearanceConfig>) {
      const payload = structuredClone(loadAdminCampaignDetail(sqlite, 'party')!.live)
      Object.assign(payload.appearance, { mechanic: 'invite', ...appearance })
      return applyCampaignPayloadLive(sqlite, {
        campaignId: 'party',
        payload,
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
        auditAction: 'CAMPAIGN_UPDATE_LIVE',
      })
    },
    guest(phone: number, slug = 'party') {
      return executeAtomicSpin(sqlite, {
        campaignSlug: slug,
        canonicalPhone: '+7916000' + String(phone).padStart(4, '0'),
        idempotencyKey: randomUUID(),
        pdnConsent: true,
        clientIp: '127.0.0.1',
        userAgent: 'Integration',
      })
    },
    page(nowMs = Date.now()) {
      const sectors = sqlite
        .prepare("SELECT * FROM campaign_sectors WHERE campaign_id='party'")
        .all() as DbSectorRow[]
      return buildPublicCampaignDTO(row(), sectors, getClinicSettingsRow(sqlite), nowMs)
    },
  }
}

it('gives every place once, says honestly that they are over and keeps nothing about the rest', () => {
  const t = setup(3)
  try {
    expect(t.publish({})).toEqual({ ok: true })
    const results = Array.from({ length: 5 }, (_, i) => t.guest(i))
    expect(results.map((r) => (r.ok ? 'ok' : r.code))).toEqual([
      'ok',
      'ok',
      'ok',
      'CAMPAIGN_EXHAUSTED',
      'CAMPAIGN_EXHAUSTED',
    ])
    const count = (table: string) => t.sqlite.prepare(`SELECT count(*) FROM ${table}`).pluck().get()
    expect(count('leads')).toBe(3)
    expect(count('spin_holds')).toBe(0)
    // The team hears that places are few and that they are over, once each.
    expect(
      t.sqlite.prepare('SELECT event_type FROM telegram_deliveries ORDER BY rowid').pluck().all()
    ).toEqual(expect.arrayContaining(['LOW_STOCK', 'EXHAUSTED']))
    for (const type of ['LOW_STOCK', 'EXHAUSTED'])
      expect(count(`telegram_deliveries WHERE event_type='${type}'`), type).toBe(1)
    const page = t.page()
    expect(page).toMatchObject({ publicState: 'exhausted', event: null })
    expect(JSON.stringify(page)).not.toMatch(/weight|stock|issued/i)
    // A guest who already has her place is told so, not that places are over.
    expect(t.guest(0)).toMatchObject({ ok: false, code: 'ALREADY_PARTICIPATED' })
  } finally {
    t.sqlite.close()
  }
})

it('freezes the event on the ticket: later edits move neither its date nor its calendar', () => {
  const t = setup()
  try {
    const event: InviteEvent = { date: day(5), time: '19:00', place: 'Зал на первом этаже' }
    const later: InviteEvent = { date: day(9), time: '18:30', place: 'Другой зал' }
    expect(t.publish({ event })).toEqual({ ok: true })
    // The clinic cannot keep data for less than the days left before the event.
    expect(retentionConflict(t.sqlite, 5)).toMatch(/BELLARTI Test/)
    expect(retentionConflict(t.sqlite, 30)).toBeNull()
    const first = t.guest(1)
    if (!first.ok) throw Error(first.message)
    expect(first.entitlement).toMatchObject({ event, revision: t.row().offer_revision })
    expect(formatMskDateYmd(first.entitlement.expiresAtMs)).toBe(event.date)
    // The header does not repeat the day the ticket already names.
    expect(t.page()).toMatchObject({ event, publicState: 'wheel', showCountdown: false })

    expect(t.publish({ event: later })).toEqual({ ok: true })
    const second = t.guest(2)
    if (!second.ok) throw Error(second.message)
    expect(second.entitlement.event).toEqual(later)
    const calendar = (revision: number | undefined) =>
      publishedEvent(t.sqlite, t.row(), revision!)?.event
    expect(calendar(first.entitlement.revision)).toEqual(event)
    expect(calendar(second.entitlement.revision)).toEqual(later)
    expect(calendar(99)).toBeUndefined()

    const desk = lookupCertificates(t.sqlite, { q: first.entitlement.code })
    expect(desk.matches).toMatchObject([{ event, status: 'ISSUED' }])
    const arrived = redeemEntitlementAtomic(t.sqlite, {
      entitlementId: first.entitlement.id,
      actorUserId: 'u-rec',
      actorRole: 'reception',
    })
    expect(arrived.ok).toBe(true)

    // The day after, the page is closed.
    expect(t.page(Date.now() + 11 * DAY_MS).publicState).toBe('ended')
  } finally {
    t.sqlite.close()
  }
})

it('keeps one place per guest, also after the evening is moved', () => {
  const t = setup(40)
  try {
    const event = (days: number) => ({ date: day(days), time: '19:00', place: 'Клиника' })
    const taken = () => t.sqlite.prepare('SELECT issued_count FROM campaign_sectors').pluck().get()
    expect(t.publish({ event: event(5) }).ok).toBe(true)
    expect(t.guest(1).ok).toBe(true)
    expect(t.guest(1)).toMatchObject({ ok: false, code: 'ALREADY_PARTICIPATED' })
    expect(t.publish({ event: event(8) }).ok).toBe(true)
    expect(t.guest(1)).toMatchObject({ ok: false, code: 'ALREADY_PARTICIPATED' })
    expect(taken()).toBe(1)
  } finally {
    t.sqlite.close()
  }
})

it('saves a draft whose evening has no date yet, and refuses to publish it', () => {
  const t = setup()
  try {
    t.sqlite.exec("UPDATE campaigns SET status='DRAFT'")
    const payload = structuredClone(loadAdminCampaignDetail(t.sqlite, 'party')!.live)
    Object.assign(payload.appearance, {
      mechanic: 'invite',
      event: { date: '', time: '19:00', place: 'Клиника' },
    })
    const save = (nextStatus?: 'ACTIVE') =>
      applyCampaignPayloadLive(t.sqlite, {
        campaignId: 'party',
        payload,
        actorUserId: 'u-admin',
        actorRole: 'admin_marketer',
        auditAction: nextStatus ? 'CAMPAIGN_PUBLISH' : 'CAMPAIGN_UPDATE',
        nextStatus,
      })
    expect(save()).toEqual({ ok: true })
    expect(loadAdminCampaignDetail(t.sqlite, 'party')!.live.appearance.event).toEqual(
      payload.appearance.event
    )
    expect(listAdminCampaigns(t.sqlite).campaigns).toMatchObject([
      { id: 'party', endsAtLabel: 'Проверьте срок' },
    ])
    expect(save('ACTIVE')).toMatchObject({
      ok: false,
      validation: { issues: [{ field: 'appearance.event.date' }] },
    })
  } finally {
    t.sqlite.close()
  }
})

it('starts a pause between campaigns with a gift, and never with a place at an event', () => {
  const t = setup()
  try {
    seedActiveCampaign(t.handle, {
      id: 'wheel',
      slug: 'wheel',
      cooldownMode: 'CLINIC_COOLDOWN_DAYS',
      cooldownDays: 30,
    })
    expect(t.publish({ event: { date: day(5), time: '19:00', place: 'Клиника' } }).ok).toBe(true)
    expect(t.guest(1).ok).toBe(true)
    expect(t.guest(1, 'wheel').ok).toBe(true)
    expect(t.publish({ event: null }).ok).toBe(true)
    expect(t.guest(2).ok).toBe(true)
    expect(t.guest(2, 'wheel')).toMatchObject({ ok: false, code: 'ALREADY_PARTICIPATED' })
    // The other way round: a gift from the wheel leaves the evening open.
    expect(t.guest(3, 'wheel').ok).toBe(true)
    expect(t.publish({ event: { date: day(6), time: '19:00', place: 'Клиника' } }).ok).toBe(true)
    expect(t.guest(3).ok).toBe(true)
  } finally {
    t.sqlite.close()
  }
})
