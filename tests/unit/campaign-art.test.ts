import { campaignChanges } from '../../shared/domain/campaign-changes'
import { campaignTheme, headerColors } from '../../app/utils/campaignTheme'
import {
  appearanceConfigSchema,
  buildStarterSectors,
  campaignEditorPayloadSchema,
  createCampaignSchema,
  defaultFormFields,
} from '../../shared/schemas/campaign'
import { paintSectors, selectedPalette, wheelPalettes } from '../../app/utils/wheelPalette'
import { contrastRatio, pickAccessibleInk } from '../../shared/domain/wcag'
import { sectorSwatch, FEATURED_SECTOR } from '../../shared/domain/wheel'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, it } from 'vitest'
import {
  CAMPAIGN_BACKDROPS,
  backdropPath,
  backdropWash,
  findBackdrop,
} from '../../shared/constants/campaign-art'
import {
  CURATED_PRESETS,
  HEADER_STYLES,
  PRESET_IDS,
  availablePresets,
  getPresetById,
} from '../../shared/constants/presets'

it('ships a landscape, portrait and thumbnail for every backdrop', async () => {
  const paths = new Set<string>()
  for (const preset of CURATED_PRESETS) {
    const collection = CAMPAIGN_BACKDROPS[preset.id]
    expect(collection.length, preset.id).toBeGreaterThan(0)
    for (const item of collection) {
      const path = backdropPath(item.id)
      for (const variant of [undefined, 'portrait', 'thumb'] as const) {
        const file = backdropPath(item.id, variant)
        expect(paths.has(file), file).toBe(false)
        paths.add(file)
        const { width, height, format } = await sharp(join('public', file)).metadata()
        expect(format, file).toBe('webp')
        if (variant === 'portrait') expect(height, file).toBeGreaterThan(width)
        else expect(width, file).toBeGreaterThan(height)
      }
      expect(findBackdrop(path)).toMatchObject({ ...item, preset: preset.id })
    }
  }
})

it.each(PRESET_IDS)('keeps every word of the %s theme readable', (id) => {
  const { palette, wheel, envelope } = getPresetById(id)
  for (const style of HEADER_STYLES) {
    const { ink, fill } = headerColors(palette, style)
    expect(contrastRatio(ink, fill), style).toBeGreaterThanOrEqual(4.5)
  }
  const pairs: Array<[ink: string, ground: string]> = [
    [pickAccessibleInk(envelope, '#2c2013', '#fff6e2'), envelope],
    [palette.ink, palette.block],
    [palette.soft, palette.block],
    [palette.ctaInk, palette.cta],
    [palette.deepInk, palette.deep],
    [palette.deepCtaInk, palette.deepCta],
    [palette.paperInk, palette.paper],
    [palette.paperSoft, palette.paper],
    ...wheel.map((tone): [string, string] => [pickAccessibleInk(tone, palette.paperInk), tone]),
  ]
  for (const [ink, ground] of pairs)
    expect(contrastRatio(ink, ground), ink + ' on ' + ground).toBeGreaterThanOrEqual(4.5)
  // The button and the wheel have to stand out from the flat colour under them.
  expect(contrastRatio(palette.cta, palette.block)).toBeGreaterThanOrEqual(3)
})

// Photos have a local wash under the words. Colour fields must work without it, even at the edges.
it.each(PRESET_IDS)(
  'keeps the words of the %s theme readable over every background',
  async (id) => {
    const { palette } = getPresetById(id)
    const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))
    const light = channels(palette.block)
    for (const item of CAMPAIGN_BACKDROPS[id]) {
      const { id: art } = item
      const wash = backdropWash(item)
      for (const variant of ['portrait', undefined] as const) {
        const image = sharp(join('public', backdropPath(art, variant)))
        const { data } = await image
          .resize(40, 40, { fit: 'fill' })
          .removeAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true })
        let worst = 21
        let button = 21
        for (let at = 0; at < data.length; at += 3) {
          const ground =
            '#' +
            light
              .map((value, i) => Math.round(value * wash + data[at + i]! * (1 - wash)))
              .map((value) => value.toString(16).padStart(2, '0'))
              .join('')
          worst = Math.min(
            worst,
            contrastRatio(palette.ink, ground),
            contrastRatio(palette.soft, ground)
          )
          button = Math.min(button, contrastRatio(palette.cta, ground))
        }
        expect(worst, `${id} ${art} ${variant ?? 'wide'}`).toBeGreaterThanOrEqual(4.5)
        expect(button, `${id} ${art} ${variant ?? 'wide'}`).toBeGreaterThanOrEqual(3)
      }
    }
  }
)

it('takes retired themes out of the choice but keeps them for campaigns that use them', () => {
  const current = availablePresets().map(({ id }) => id)
  expect(current).toEqual([
    'reme-graphite',
    'cherry-velvet',
    'mineral-fig',
    'new-year-fir',
    'midnight-ruby',
    'sapphire',
    'amethyst',
    'malachite',
    'coffee-amber',
  ])
  for (const presetId of PRESET_IDS) {
    expect(createCampaignSchema.safeParse({ presetId }).success).toBe(current.includes(presetId))
    expect(campaignEditorPayloadSchema.shape.themePreset.parse(presetId)).toBe(presetId)
    expect(getPresetById(presetId).id).toBe(presetId)
    expect(availablePresets(presetId).map(({ id }) => id)).toContain(presetId)
  }
})

it('limits the lighter text wash to the matching theme and its own background', () => {
  const tint = (backgroundImagePath: string) =>
    campaignTheme({ presetId: 'sapphire', headerStyle: 'plain', backgroundImagePath }).style[
      '--campaign-tint'
    ]
  expect(tint(backdropPath('sapphire-glow'))).toBe('0%')
  expect(tint(backdropPath('moon-water'))).toBe('70%')
  expect(tint(backdropPath('porcelain-glow'))).toBe('84%')
  expect(tint('/uploads/' + 'a'.repeat(32) + '.webp')).toBe('84%')
})

it('keeps the original header for saved campaigns and rejects arbitrary styles', () => {
  const { palette } = getPresetById('new-year-fir')
  expect(headerColors(palette, appearanceConfigSchema.parse({}).headerStyle)).toEqual({
    fill: palette.block,
    ink: palette.ink,
  })
  expect(headerColors(palette, 'button')).toEqual({ fill: palette.cta, ink: palette.ctaInk })
  expect(appearanceConfigSchema.safeParse({ headerStyle: '#ff0000' }).success).toBe(false)
})

it('recolours 2–12 sectors without changing stock, draw weights or the bronze highlight', () => {
  for (const count of [2, 5, 6, 12]) {
    const sectors = Array.from({ length: count }, (_, i) => ({
      colorHex: '#FFFFFF',
      weight: i + 1,
      stockCap: i + 2,
      featured: i === 1,
    }))
    const theme = 'new-year-fir'
    for (const palette of wheelPalettes(theme)) {
      paintSectors(sectors, palette.tones)
      expect(selectedPalette(theme, sectors)?.label).toBe(palette.label)
      expect(sectors[1]).toMatchObject({ featured: true, weight: 2, stockCap: 3 })
      expect(sectorSwatch(sectors[1]!)).toBe(FEATURED_SECTOR.swatch)
      // Neighbours always differ, also where the last wedge meets the first.
      const colors = sectors.map(({ colorHex }) => colorHex)
      expect(colors.every((color, i) => color !== colors[(i + 1) % count])).toBe(true)
    }
    sectors[0]!.colorHex = '#FFFDDD'
    expect(selectedPalette(theme, sectors)).toBeUndefined()
  }
})

it('shows one visual change but keeps real prize edits in the publication summary', () => {
  const before = campaignEditorPayloadSchema.parse({
    name: 'Пример акции',
    slug: 'gift-launch',
    appearance: {},
    legal: {},
    result: {},
    form: { fields: defaultFormFields() },
    sectors: buildStarterSectors('brandbook-olive'),
  })
  const after = structuredClone(before)
  after.editRevision = 10
  after.sectors[0]!.issuedCount = 7
  expect(campaignChanges(before, after)).toEqual([])
  after.appearance.headerStyle = 'tonal'
  expect(campaignChanges(before, after)).toEqual([
    { label: 'Заливка шапки', from: 'Как фон', to: 'В тон теме' },
  ])
  after.appearance.headerStyle = before.appearance.headerStyle
  after.endsAtDate = '2027-01-09'
  expect(campaignChanges(before, after)).toEqual([
    { label: 'Окончание', from: 'не задано', to: '09.01.2027' },
  ])
  after.endsAtDate = before.endsAtDate
  paintSectors(after.sectors, ['#FBF5F9', '#EAD7E2', '#C79BB0', '#5A384E'])
  after.appearance.rimStyle = 'sculpted'
  expect(campaignChanges(before, after)).toEqual([{ label: 'Колесо и фон', artwork: true }])
  after.sectors[1]!.stockCap = 6
  after.sectors[1]!.weight = 48
  expect(campaignChanges(before, after)).toEqual([
    { label: 'Колесо и фон', artwork: true },
    expect.objectContaining({
      label: expect.stringMatching(/^Подарок 2/),
      to: expect.stringMatching(/лимит 6 · вес 48/),
    }),
  ])
})
