import { describe, expect, it } from 'vitest'
import { afterVisitPath, reviewLinks } from '../../shared/domain/after-visit'
import { friendPath } from '../../shared/domain/attribution'
import { certificateReminder, reminderDate } from '../../shared/domain/calendar'
import { DAY_MS, mskDateEndInclusiveMs } from '../../shared/domain/msk'
import { updateClinicSettingsSchema } from '../../shared/schemas/admin'
import { ANALYTICS_SOURCES, placementName } from '../../shared/constants/placements'

const yandex = 'https://yandex.ru/maps/org/clinic/1/reviews/'

describe('review links', () => {
  const save = (links: Record<string, string>) =>
    updateClinicSettingsSchema.safeParse({
      revision: 1,
      reviewLinks: { yandex: '', twoGis: '', prodoctorov: '', ...links },
    }).success

  it('accepts an address only on the site it is named after', () => {
    expect(save({})).toBe(true)
    expect(save({ yandex, twoGis: 'https://2gis.ru/moscow/firm/1' })).toBe(true)
    for (const wrong of [
      'http://yandex.ru/maps/org/clinic/1',
      'https://user:pass@yandex.ru/maps',
      'https://yandex.ru:8443/maps',
      'https://yandex.ru.example.test/maps',
      'https://notyandex.ru/maps',
      'https://yandex.ru/maps org',
      'javascript:alert(1)//yandex.ru',
      'https://2gis.ru/moscow/firm/1',
    ])
      expect(save({ yandex: wrong }), wrong).toBe(false)
    expect(save({ otzovik: 'https://yandex.ru/' })).toBe(false)
  })

  it('shows saved links in one order and drops everything that is not an address', () => {
    expect(
      reviewLinks({ prodoctorov: 'https://prodoctorov.ru/moskva/lpu/1/', yandex }).map(
        (l) => l.label
      )
    ).toEqual(['Яндекс Карты', 'ПроДокторов'])
    expect(reviewLinks({ yandex: 'https://example.test/', twoGis: 7 })).toEqual([])
    for (const broken of [null, 'text', [], undefined]) expect(reviewLinks(broken)).toEqual([])
  })
})

it('tags a friend with the source alone and names it for staff', () => {
  expect(friendPath('first-visit')).toBe('/c/first-visit?utm_source=friend')
  expect(afterVisitPath('first-visit')).toBe('/spasibo?c=first-visit')
  expect(placementName('friend')).toBe('Подруга')
  expect(ANALYTICS_SOURCES).toContain('friend')
})

describe('calendar reminder', () => {
  // 23:30 in Moscow on 10 January: the day there, not in UTC, decides.
  const now = Date.UTC(2027, 0, 10, 20, 30)
  const file = (until: string) =>
    certificateReminder({
      slug: 'winter',
      expiresAtMs: mskDateEndInclusiveMs(until),
      now,
      pageUrl: 'https://wheel.example.test/c/winter',
      phone: '+7 900 000 00 00',
    })

  it('stands three days before the last one and disappears when that day has come', () => {
    expect(reminderDate(mskDateEndInclusiveMs('2027-01-14'), now)).toBe('2027-01-11')
    expect(reminderDate(mskDateEndInclusiveMs('2027-01-13'), now)).toBeNull()
    expect(reminderDate(now - DAY_MS, now)).toBeNull()
    expect(file('2027-01-13')).toBeNull()
  })

  it('writes one all-day event in lines a calendar can read', () => {
    const text = file('2027-02-02')!
    expect(text).toContain('DTSTART;VALUE=DATE:20270130\r\nDTEND;VALUE=DATE:20270131\r\n')
    expect(text).toContain('DTSTAMP:20270110T203000Z\r\n')
    const lines = text.split('\r\n')
    expect(lines.every((line) => Buffer.byteLength(line) <= 75)).toBe(true)
    const unfolded = text.replaceAll('\r\n ', '')
    expect(unfolded).toContain('SUMMARY:Подарок Re’Me Clinic действует до 2 февраля 2027\r\n')
    expect(unfolded).toContain('Сертификат: https://wheel.example.test/c/winter\r\n')
  })
})
