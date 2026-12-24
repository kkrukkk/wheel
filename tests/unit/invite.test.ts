import { describe, expect, it } from 'vitest'
import { validateCampaignConfig } from '../../shared/domain/campaign-validation'
import { campaignChanges } from '../../shared/domain/campaign-changes'
import { eventInvitation } from '../../shared/domain/calendar'
import { eventDayLabel, matchEventCopy } from '../../shared/domain/invite'
import { switchMechanic } from '../../shared/domain/switch-mechanic'
import {
  buildDefaultAppearance,
  buildDefaultLegal,
  buildDefaultResult,
  buildStarterSectors,
  campaignEditorPayloadSchema,
  defaultFormFields,
  type CampaignEditorPayload,
} from '../../shared/schemas/campaign'

const now = Date.parse('2026-12-24T09:00:00+03:00')
const party = { date: '2026-12-29', time: '19:00', place: 'Re’Me Clinic, пр-д Берёзовой Рощи, 10' }

function draft(mechanic: 'wheel' | 'invite' = 'invite'): CampaignEditorPayload {
  return campaignEditorPayloadSchema.parse({
    name: 'Приглашение',
    slug: 'party',
    cooldownMode: 'INDEPENDENT',
    validityMode: 'RELATIVE_DAYS',
    validityRelativeDays: 14,
    themePreset: 'reme-graphite',
    appearance: buildDefaultAppearance('reme-graphite', mechanic),
    form: { fields: defaultFormFields() },
    legal: { ...buildDefaultLegal(), pdnDocument: 'Согласие', privacyDocument: 'Политика' },
    result: buildDefaultResult(),
    sectors: buildStarterSectors('reme-graphite', mechanic),
  })
}
const check = (p: CampaignEditorPayload, more = {}) =>
  validateCampaignConfig(p, { nowMs: now, dataRetentionDays: 365, ...more })
const codes = (p: CampaignEditorPayload, more = {}) => check(p, more).issues.map((i) => i.code)

describe('an invitation in the editor', () => {
  it('is ready to publish from the start with one limited gift', () => {
    const p = draft()
    expect(p.sectors).toHaveLength(1)
    expect(p.sectors[0]!.stockCap).toBeGreaterThan(0)
    expect(check(p)).toMatchObject({ ready: true, warnings: [] })
  })

  it('takes over a wheel: one attempt by phone, one gift, and the words that suit it', () => {
    const p = draft('wheel')
    Object.assign(p.appearance, {
      giftMethod: 'messengers',
      pageLayout: 'spin_first',
      allowRespin: true,
    })
    switchMechanic(p, 'invite')
    expect(p.appearance).toMatchObject({
      giftMethod: 'phone',
      pageLayout: 'form_first',
      allowRespin: false,
      compareLayouts: false,
      ctaLabel: 'Получить подарок',
      headline: 'Подарок к вашему визиту',
    })
    expect(codes(p)).toEqual(['INVITE_ONE_GIFT'])
    p.sectors = p.sectors.slice(0, 1)
    expect(check(p).ready).toBe(true)

    p.appearance.event = party
    matchEventCopy(p)
    expect(p.appearance.ctaLabel).toBe('Получить приглашение')
    expect(p.result.resultHeadline).toBe('Приглашение')
    switchMechanic(p, 'envelope')
    expect(p.appearance.ctaLabel).toBe('Открыть конверт')
    expect(p.result.resultHeadline).toBe('Подарочный сертификат')
    // The date is kept for the way back, and says nothing meanwhile.
    expect(p.appearance.event).toEqual(party)
  })

  it('keeps the words a marketer wrote', () => {
    const p = draft()
    p.appearance.ctaLabel = 'Приду!'
    p.result.resultHeadline = 'Ждём вас'
    p.appearance.event = party
    matchEventCopy(p)
    expect([p.appearance.ctaLabel, p.result.resultHeadline]).toEqual(['Приду!', 'Ждём вас'])
  })

  it('never lets an invitation wait for a draw that does not happen', () => {
    for (const change of [
      { allowRespin: true },
      { pageLayout: 'spin_first' as const },
      { compareLayouts: true },
      { giftMethod: 'messengers' as const },
    ]) {
      const p = draft()
      Object.assign(p.appearance, change)
      expect(codes(p), JSON.stringify(change)).toEqual(['INVITE_PHONE_ONLY'])
    }
  })

  it('promises a gift to everyone only without a limit', () => {
    const p = draft()
    for (const headline of [
      'Подарок каждому гостю',
      'Каждому гостю подарок',
      'Приходите и гарантированно получите уход',
    ]) {
      p.appearance.headline = headline
      expect(codes(p), headline).toEqual(['FALSE_GUARANTEE'])
    }
    p.sectors[0]!.stockCap = null
    expect(codes(p)).toEqual([])
  })

  it('stays editable after the last place is taken', () => {
    const p = draft()
    p.sectors[0]!.stockCap = 3
    p.sectors[0]!.issuedCount = 3
    const result = check(p)
    expect(result.ready).toBe(true)
    expect(result.warnings.map((w) => w.code)).toEqual(['INVITE_SOLD_OUT'])
  })
})

describe('an event', () => {
  it('replaces the term of the certificate, even one that has passed', () => {
    const p = draft()
    p.appearance.event = party
    p.validityMode = 'FIXED_DATE'
    p.validityFixedDate = '2020-01-01'
    expect(codes(p)).toEqual([])
    p.appearance.event = { ...party, date: '2026-12-23' }
    expect(check(p).issues).toMatchObject([
      { field: 'appearance.event.date', message: 'Мероприятие уже прошло. Выберите новую дату.' },
    ])
    p.appearance.event = party
    p.startsAtDate = '2026-12-30'
    expect(check(p).issues).toMatchObject([
      { code: 'CERTIFICATE_EXPIRES_TOO_EARLY', field: 'appearance.event.date' },
    ])
  })

  it('warns about a new date only when somebody holds the old one', () => {
    const p = draft()
    p.appearance.event = { ...party, date: '2026-12-30' }
    const warned = (issuedCount: number) =>
      check(p, {
        liveEvent: party,
        existingSectorsById: new Map([['gift', { issuedCount }]]),
      }).warnings.map((w) => w.code)
    p.sectors[0]!.id = 'gift'
    expect(warned(0)).toEqual([])
    expect(warned(2)).toEqual(['EVENT_CHANGED_AFTER_ISSUE'])
    p.appearance.event = party
    expect(warned(2)).toEqual([])
  })

  it('can be saved half-filled, and is published only with a date, a time and a place', () => {
    const p = draft()
    for (const [change, field] of [
      [{ date: '' }, 'date'],
      [{ time: '' }, 'time'],
      [{ place: ' ' }, 'place'],
    ] as const) {
      p.appearance.event = { ...party, ...change }
      expect(campaignEditorPayloadSchema.safeParse(p).success, field).toBe(true)
      expect(check(p).issues.map((i) => i.field)).toEqual(['appearance.event.' + field])
    }
    for (const wrong of [{ date: '2026-02-30' }, { time: '24:00' }]) {
      p.appearance.event = { ...party, ...wrong }
      expect(campaignEditorPayloadSchema.safeParse(p).success, JSON.stringify(wrong)).toBe(false)
    }
  })

  it('is one line in the summary of changes', () => {
    const before = draft()
    const after = structuredClone(before)
    after.appearance.event = party
    expect(campaignChanges(before, after)).toEqual([
      {
        label: 'Мероприятие',
        from: 'не задано',
        to: '29 декабря, вторник, 19:00 · Re’Me Clinic, пр-д Берёзовой Рощи, 10',
      },
    ])
  })

  it('reads as a day of the week in Moscow', () => {
    expect(eventDayLabel(party)).toBe('29 декабря, вторник, 19:00')
    expect(eventDayLabel({ date: '2027-01-01', time: '00:30' })).toBe('1 января, пятница, 00:30')
    expect(eventDayLabel({ date: '', time: '19:00' })).toBe('Дата и время')
  })

  it('goes to a calendar in universal time, with its text escaped and folded', () => {
    const file = eventInvitation({
      slug: 'party',
      revision: 2,
      event: { ...party, place: 'Зал 1; вход со двора, 2 этаж\r\nдомофон 10' },
      title: 'Новогодний вечер в Re’Me: музыка, угощение и подарки для всех гостей клиники',
      now,
      pageUrl: 'https://wheel.example.test/c/party',
      phone: '+7 900 000 00 00',
    })
    expect(file).toContain('DTSTART:20261229T160000Z\r\n')
    expect(file).toContain('TRIGGER:-PT3H\r\n')
    expect(file).toContain('UID:party-2@reme-clinic.ru\r\n')
    const unfolded = file.replace(/\r\n /g, '')
    expect(unfolded).toContain('LOCATION:Зал 1\\; вход со двора\\, 2 этаж\\nдомофон 10\r\n')
    for (const row of file.split('\r\n')) expect(Buffer.byteLength(row)).toBeLessThanOrEqual(75)
  })
})
