import { getPresetById, type PresetId } from '~~/shared/constants/presets'

type PaintedSector = { colorHex: string }

export function wheelPalettes(theme: PresetId) {
  return [
    { label: 'По теме', colors: getPresetById(theme).wedgePalette },
    { label: 'Шёлк', colors: ['#FFF9EF', '#C5AB86', '#F0E0C7'] },
    { label: 'Шалфей', colors: ['#E7EBE1', '#465B50', '#BACAB7'] },
    { label: 'Пудра', colors: ['#FCEFE7', '#C98D87', '#F2CDC1'] },
    { label: 'Слива', colors: ['#EEE3E9', '#5A384E', '#D0A7B8'] },
    { label: 'Графит', colors: ['#F7F4EF', '#363330', '#B9B6B0'] },
  ]
}

export function paletteColor(colors: string[], index: number) {
  return colors[index % colors.length]!
}

// Read the actual swatches, including the colour under the optional bronze accent.
// A hand-edited combination never inherits a stale palette selection on reload.
export function selectedPalette(theme: PresetId, sectors: PaintedSector[]) {
  return wheelPalettes(theme).find(({ colors }) =>
    sectors.every(({ colorHex }, i) => colorHex.toUpperCase() === paletteColor(colors, i))
  )
}

export function paintSectors(sectors: PaintedSector[], colors: string[]) {
  sectors.forEach((sector, i) => {
    sector.colorHex = paletteColor(colors, i)
  })
}

export const rimOptions = [
  { value: 'architectural', label: 'Камень' },
  { value: 'sculpted', label: 'Бронза' },
  { value: 'medallion', label: 'Обсидиан' },
] as const
