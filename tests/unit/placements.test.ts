import { describe, expect, it } from 'vitest'
import { cleanAttribution, parseAttribution, campaignPath } from '../../shared/domain/attribution'
import { mediumName, placementName } from '../../shared/constants/placements'
import { buildTildaInlineSnippet } from '../../shared/domain/tilda'

describe('source and channel labels for staff', () => {
  it('only passes normalized tags and opaque click IDs to the standalone page and the lead', () => {
    const tags = parseAttribution(
      '?utm_source=Telegram&utm_medium=MESSENGER&utm_term=guest%40example.test&utm_campaign=8%20900%20000%2000%2000&gclid=XyZ-67&embed=1&token=secret'
    )
    expect(tags).toEqual({ utmSource: 'telegram', utmMedium: 'messenger', gclid: 'XyZ-67' })
    expect(campaignPath('first-visit', tags)).toBe(
      '/c/first-visit?utm_source=telegram&utm_medium=messenger&gclid=XyZ-67'
    )
    expect(
      cleanAttribution({
        utmSource: ' ВЕСНА ',
        utmCampaign: '+79000000000',
        utmTerm: 'a@b.ru',
        yclid: 'A12',
        fbclid: 'url/with/query',
      })
    ).toEqual({ utmSource: 'весна', yclid: 'A12' })
  })
  it('names share-dialog placements, common sources and untagged visits in words', () => {
    expect(placementName('qr_clinic')).toBe('QR на стойке')
    expect(placementName('yandex_direct')).toBe('Яндекс Директ')
    expect(placementName('direct')).toBe('Без метки')
    expect(placementName('Yandex_Direct')).toBe('Яндекс Директ')
    expect(mediumName('OFFLINE')).toBe('Офлайн')
  })

  it('keeps an unknown value as typed, including prototype keys', () => {
    expect(placementName('partner_blog')).toBe('partner_blog')
    expect(placementName('constructor')).toBe('constructor')
    expect(mediumName('toString')).toBe('toString')
    expect(mediumName('—')).toBe('—')
    expect(mediumName('offline')).toBe('Офлайн')
  })
})

describe('Tilda inline snippet', () => {
  it('gives each campaign its own frame, so two blocks on one page size separately', () => {
    const id = (slug: string) =>
      /id="([^"]+)"/.exec(
        buildTildaInlineSnippet({ publicOrigin: 'https://wheel.test', slug })
      )?.[1]
    expect(id('first-visit')).toBe('reme-wheel-first-visit')
    expect(id('winter')).not.toBe(id('first-visit'))
    const snippet = buildTildaInlineSnippet({ publicOrigin: 'https://wheel.test', slug: 'winter' })
    expect(snippet).toContain('document.getElementById("reme-wheel-winter")')
  })
})
