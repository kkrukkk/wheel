import { getPresetById, type PresetId, type WheelTones } from '~~/shared/constants/presets'
import { wheelColors } from '~~/shared/domain/wheel'

type PaintedSector = { colorHex: string }

export function wheelPalettes(theme: PresetId): Array<{ label: string; tones: WheelTones }> {
  return [
    { label: 'По теме', tones: getPresetById(theme).wheel },
    { label: 'Шёлк', tones: ['#FFF9EF', '#F0E0C7', '#C5AB86', '#6E5A3C'] },
    { label: 'Шалфей', tones: ['#F4F7EE', '#D9E2D0', '#A9BA98', '#465B50'] },
    { label: 'Пудра', tones: ['#FFF6F1', '#F8DDD3', '#E3ABA0', '#8A4A48'] },
    { label: 'Слива', tones: ['#FBF5F9', '#EAD7E2', '#C79BB0', '#5A384E'] },
    { label: 'Графит', tones: ['#FAF8F5', '#E0DDD7', '#ABA7A0', '#363330'] },
  ]
}

// Read the actual swatches, including the colour under the optional bronze accent.
// A hand-edited combination never inherits a stale palette selection on reload.
export function selectedPalette(theme: PresetId, sectors: PaintedSector[]) {
  return wheelPalettes(theme).find(({ tones }) => {
    const colors = wheelColors(tones, sectors.length)
    return sectors.every(({ colorHex }, i) => colorHex.toUpperCase() === colors[i])
  })
}

export function paintSectors(sectors: PaintedSector[], tones: WheelTones) {
  const colors = wheelColors(tones, sectors.length)
  sectors.forEach((sector, i) => {
    sector.colorHex = colors[i]!
  })
}

export const rimOptions = [
  { value: 'architectural', label: 'Тёмный' },
  { value: 'sculpted', label: 'Светлый' },
  { value: 'medallion', label: 'С точками' },
  { value: 'notches', label: 'Насечки' },
  { value: 'pearls', label: 'Бусины' },
  { value: 'brushed', label: 'Шлифовка' },
  { value: 'filigree', label: 'Филигрань' },
] as const
