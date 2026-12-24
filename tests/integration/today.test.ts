import { expect, it } from 'vitest'
import { readToday } from '../../server/utils/today'
import { DAY_MS } from '../../shared/domain/msk'
import { createTestDb, seedActiveCampaign } from './campaign-fixture'

const HOUR = 3_600_000
/** Noon in Moscow. */
const now = Date.UTC(2026, 11, 23, 9)

it('queues calls by urgency and compares the day with yesterday', () => {
  const h = createTestDb(':memory:')
  try {
    seedActiveCampaign(h, { id: 'desk', slug: 'desk' })
    const lead = h.sqlite
      .prepare(`INSERT INTO leads(id,opaque_id,campaign_id,canonical_phone,display_name,custom_fields_json,follow_up_status,follow_up_note,attribution_json,consent_snapshot_json,marketing_consent,created_at_ms,erased_at_ms)
        VALUES (@id,@id,'desk',@phone,'','{}',@stage,@note,'{}','{}',0,@issued,@erased)`)
    const gift = h.sqlite
      .prepare(`INSERT INTO entitlements(id,lead_id,campaign_id,sector_id,idempotency_key_hash,idempotency_expires_at_ms,opaque_lookup_token,code,code_mode,status,redeemed_at_ms,expires_at_ms,terms_snapshot_json,created_at_ms)
        VALUES ('e-'||@id,@id,'desk','desk-fall',@id,@issued,'t-'||@id,'PROMO','STATIC',@status,@redeemed,@expires,json_object('shortLabel','Массаж','event',json(@event)),@issued)`)
    let n = 0
    const guest = (
      id: string,
      hoursAgo: number,
      daysLeft: number,
      rest: {
        stage?: string
        note?: string
        status?: string
        redeemed?: number
        phone?: null
        erased?: number
        event?: object
      } = {}
    ) => {
      const issued = now - hoursAgo * HOUR
      const phone = rest.phone === null ? null : '+7900000' + String(1000 + n++)
      const { stage = 'NEW', note = null, erased = null } = rest
      lead.run({ id, phone, stage, note, issued, erased })
      const { status = 'ISSUED', redeemed = null } = rest
      const event = JSON.stringify(rest.event ?? null)
      gift.run({ id, issued, status, redeemed, event, expires: now + daysLeft * DAY_MS })
    }
    guest('waiting', 80, 10)
    guest('missed', 1, 10, { note: '23.12.2026, 11:30 МСК · Не дозвонились' })
    guest('reached-later', 2, 10, {
      note: '23.12.2026, 11:40 МСК · Ожидает подтверждения\n23.12.2026, 11:30 МСК · Не дозвонились',
    })
    guest('new', 0.5, 10)
    guest('last-days', 200, 2)
    guest('last-day', 200, 0.2, { stage: 'CONTACTED' })
    // Nobody to call about these.
    guest('reached', 200, 10, { stage: 'CONTACTED' })
    guest('booked', 3, 1, { stage: 'BOOKED' })
    guest('late', 200, -0.1)
    guest('came', 30, 10, { status: 'REDEEMED', redeemed: now - HOUR })
    guest('cancelled', 30, 10, { status: 'VOIDED' })
    guest('no-phone', 1, 10, { phone: null })
    guest('erased', 1, 10, { erased: now })
    guest('evening', 1, 2, { event: { date: '2026-12-25', time: '19:00', place: 'Клиника' } })
    h.sqlite
      .prepare(
        "INSERT INTO journeys(id,campaign_id,mode,started_ms) VALUES ('a','desk','form_first',?),('b','desk','form_first',?),('c','desk','form_first',?)"
      )
      .run(now - HOUR, now - 20 * HOUR, now - 60 * HOUR)

    const report = readToday(h.sqlite, now)
    expect(report.calls.map((call) => [call.opaqueId, call.reason])).toEqual([
      ['new', 'fresh'],
      ['reached-later', 'fresh'],
      ['last-day', 'expiring'],
      ['last-days', 'expiring'],
      ['waiting', 'waiting'],
      ['missed', 'missed'],
    ])
    expect(report.callsTotal).toBe(6)
    expect(report.calls[0]).toMatchObject({ gift: 'Массаж', phone: '+79000001003' })
    expect(report.entries).toEqual({ today: 1, yesterday: 1 })
    expect(report.issued).toEqual({ today: 7, yesterday: 2 })
    expect(report.redeemed).toEqual({ today: 1, yesterday: 0 })
    expect(report.campaigns).toMatchObject([{ id: 'desk', issuedToday: 7 }])
  } finally {
    h.sqlite.close()
  }
})
