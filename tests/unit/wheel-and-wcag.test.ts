import { describe, expect, it } from 'vitest'
import { NOTE_LINE, TITLE_LINE, noteWidth, titleWidth } from '../../shared/domain/lettering'
import {
  computeTargetRotationDeg,
  crampedLabels,
  MIN_WHEEL_TYPE_PX,
  PHONE_WHEEL_DIAMETER,
  resolveVisibleWheelSectors,
  WHEEL,
  wheelColors,
  wheelLabelCircle,
  wheelLabels,
  labelTurn,
  type WheelLabel,
  type WheelSectorInput,
} from '../../shared/domain/wheel'
import {
  contrastRatio,
  evaluateContrast,
  hasLowAdjacentSeparation,
  pickAccessibleInk,
} from '../../shared/domain/wcag'

const sampleSectors: WheelSectorInput[] = [
  { id: '1', shortLabel: '6 000 ₽', colorHex: '#FFFFFF', weight: 10, stockCap: 1, issuedCount: 1 },
  {
    id: '2',
    shortLabel: '3 000 ₽',
    colorHex: '#7B6F4B',
    weight: 20,
    stockCap: null,
    issuedCount: 5,
  },
  { id: '3', shortLabel: '1 500 ₽', colorHex: '#333333', weight: 30, stockCap: 2, issuedCount: 2 },
]

describe('Wheel geometry & probability invariants (INV-1.3, INV-2.3, AT-02)', () => {
  it('falls back to MARK_DEPLETED under AUTO_HIDE when only 1 eligible sector remains (AT-10)', () => {
    const visible = resolveVisibleWheelSectors(sampleSectors, 'AUTO_HIDE')
    expect(visible.length).toBe(3)
    expect(visible.find((s) => s.id === '2')?.probabilityPct).toBeCloseTo(100, 4)
    expect(visible.find((s) => s.id === '1')?.isDepleted).toBe(true)
    expect(visible.find((s) => s.id === '1')?.probabilityPct).toBe(0)
  })

  it('hides depleted slices under AUTO_HIDE when >= 2 eligible sectors remain', () => {
    const twoEligible: WheelSectorInput[] = [
      { ...sampleSectors[0]! },
      { ...sampleSectors[1]! },
      { ...sampleSectors[2]!, issuedCount: 0 },
    ]
    const visible = resolveVisibleWheelSectors(twoEligible, 'AUTO_HIDE')
    expect(visible.length).toBe(2)
    expect(visible.some((s) => s.id === '1')).toBe(false)
  })

  it('lands strictly inside [12%, 88%] wedge interior for both 12-o-clock and 3-o-clock pointers', () => {
    for (const pointerDeg of [0, 90]) {
      for (const ratio of [0, 0.15, 0.5, 0.85, 1]) {
        const target = computeTargetRotationDeg({
          currentDeg: 37,
          winIndex: 2,
          sliceCount: 6,
          landingOffsetRatio: ratio,
          pointerDeg,
          fullTurns: 5,
        })
        const sliceDeg = 60
        const localAtPointer = (((pointerDeg - target) % 360) + 360) % 360
        const offsetInWedge = (localAtPointer - 2 * sliceDeg) / sliceDeg
        expect(offsetInWedge).toBeGreaterThanOrEqual(0.149)
        expect(offsetInWedge).toBeLessThanOrEqual(0.851)
      }
    }
  })
})

/** The names of real prizes, short and long, as the clinic writes them. */
const NAMES = [
  ['6 000 ₽', 'BELLARTI'],
  ['−10%', 'Morpheus8'],
  ['Консультация', 'косметолога'],
  ['Массаж', '45 минут'],
  ['Диагностика', ''],
  ['Биоревитализация', 'лица'],
  ['Скидка 15% на уход', ''],
  ['Пилинг 2 в 1', 'в подарок'],
  ['3 000 ₽', 'инъекции'],
  ['Профессиональная чистка', ''],
  ['1 500 ₽', 'уход Re’Me'],
  ['Плазмотерапия', 'курс из трёх процедур'],
] as const
const named = (count: number) =>
  NAMES.slice(0, count).map(([shortLabel, shortSublabel]) => ({ shortLabel, shortSublabel }))

describe('Wheel lettering', () => {
  const cases = ([2, 3, 4, 5, 6, 8, 10, 12] as const).flatMap((count) =>
    (['tangential', 'radial', 'upright'] as const).map((mode) => [count, mode] as const)
  )
  /** The four corners of every line, in the units of the wheel, with the label turned over or not. */
  function corners(label: WheelLabel, noteSize = label.note?.size ?? 0, over = 1) {
    const { lines, size, note, x, y, mode, middle } = label
    const angle = mode === 'upright' ? 0 : ((middle - (mode === 'radial' ? 90 : 0)) * Math.PI) / 180
    const points: Array<{ line: string; x: number; y: number }> = []
    let top =
      -(lines.length * TITLE_LINE.height * size) / 2 -
      ((note?.lines.length ?? 0) * NOTE_LINE.height * noteSize) / 2
    const add = (line: string, width: number, box: typeof TITLE_LINE, scale: number) => {
      for (const side of [-0.5, 0.5])
        for (const edge of [box.top, box.baseline]) {
          const [u, v] = [side * width * over, (top + edge * scale) * over]
          points.push({
            line,
            x: x + u * Math.cos(angle) - v * Math.sin(angle) - WHEEL.centre,
            y: y + u * Math.sin(angle) + v * Math.cos(angle) - WHEEL.centre,
          })
        }
      top += box.height * scale
    }
    for (const line of lines) add(line, titleWidth(line) * size, TITLE_LINE, size)
    for (const line of note?.lines ?? []) add(line, noteWidth(line) * noteSize, NOTE_LINE, noteSize)
    return points
  }

  it.each(cases)('keeps every word inside its wedge, %i sectors, %s', (count, mode) => {
    const sectors = named(count)
    const step = 360 / count
    for (const [i, label] of wheelLabels(sectors, mode).entries()) {
      // Nothing is cut: without line breaks and hyphens the words are the clinic's own.
      const letters = (text: string) => text.replace(/[\s\u2011-]/gu, '')
      expect(letters(label.lines.join(''))).toBe(letters(sectors[i]!.shortLabel))

      if (mode === 'upright') {
        // A level label turns against the disc: its circle has to stay inside the wedge.
        const { radius, orbit } = wheelLabelCircle(count)
        expect(radius).toBeLessThan(orbit * Math.sin(Math.PI / count) + 0.01)
        expect(orbit + radius).toBeLessThan(WHEEL.disc)
        expect(orbit - radius).toBeGreaterThan(WHEEL.hub)
        for (const { line, x, y } of corners(label))
          expect(
            Math.hypot(x - (label.x - WHEEL.centre), y - (label.y - WHEEL.centre)),
            line
          ).toBeLessThanOrEqual(radius + 0.01)
        continue
      }
      for (const over of [1, -1])
        for (const { line, x, y } of corners(label, label.noteMax || undefined, over)) {
          const far = Math.hypot(x, y)
          expect(far, line).toBeLessThan(WHEEL.disc)
          expect(far, line).toBeGreaterThan(WHEEL.hub)
          const degrees = ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360
          expect(degrees, line).toBeGreaterThan(i * step)
          expect(degrees, line).toBeLessThan((i + 1) * step)
        }
    }
  })

  it('never leaves a name upside down, wherever the wheel stops', () => {
    for (const mode of ['tangential', 'radial', 'upright'] as const)
      for (const label of wheelLabels(named(6), mode))
        for (let wheel = 0; wheel < 360; wheel += 7) {
          if (mode === 'upright') {
            expect(labelTurn(label, wheel)).toBe(0)
            continue
          }
          const turn = ((labelTurn(label, wheel) + wheel) * Math.PI) / 180
          expect(Math.cos(turn)).toBeGreaterThan(-0.02)
        }
  })

  it('sets short names across and turns a crowded wheel along the radius', () => {
    const modes = (count: number) => new Set(wheelLabels(named(count)).map(({ mode }) => mode))
    expect(modes(4)).toEqual(new Set(['tangential']))
    expect(modes(8)).toEqual(new Set(['radial']))
  })

  it('lets a note grow on a small wheel, never shrink', () => {
    for (const [count, mode] of cases)
      for (const { note, noteMax } of wheelLabels(named(count), mode))
        if (note) expect(noteMax).toBeGreaterThanOrEqual(note.size)
  })

  it('gives amounts one size and never lets a word outshout them', () => {
    const labels = wheelLabels(named(6))
    const [first, percent, ...words] = labels
    expect(percent!.size).toBe(first!.size)
    for (const word of words) expect(word.size).toBeLessThanOrEqual(first!.size)
  })

  it('names the prizes that a 360px phone can only show in tiny type', () => {
    expect(crampedLabels(named(6))).toEqual([])
    const dense = named(12)
    const cramped = crampedLabels(dense).map(({ shortLabel }) => shortLabel)
    expect(cramped).toContain('Профессиональная чистка')
    expect(cramped).not.toContain('6 000 ₽')
    const scale = PHONE_WHEEL_DIAMETER / WHEEL.size
    for (const [i, { size }] of wheelLabels(dense).entries())
      expect(size * scale < MIN_WHEEL_TYPE_PX).toBe(cramped.includes(dense[i]!.shortLabel))
  })

  it('uses the deep colour once and never puts equal colours side by side', () => {
    for (let count = 2; count <= 12; count++) {
      const colors = wheelColors(['a', 'b', 'c', 'deep'], count)
      expect(colors.filter((color) => color === 'deep')).toHaveLength(1)
      expect(colors.every((color, i) => color !== colors[(i + 1) % count])).toBe(true)
    }
  })
})

describe('WCAG 2.1 contrast guardrails', () => {
  it('flags forbidden brandbook pairings and passes approved ReMe pairings', () => {
    expect(evaluateContrast('#FFFFFF', '#CFB87C').passesAA).toBe(false)
    expect(evaluateContrast('#FFFFFF', '#D6CCA6').passesAA).toBe(false)
    expect(evaluateContrast('#7B6F4B', '#F5EFE7').passesAA).toBe(false)
    expect(evaluateContrast('#FFFFFF', '#7B6F4B').passesAA).toBe(true)
    expect(evaluateContrast('#3B3127', '#F2EBE0').passesAAA).toBe(true)
    expect(hasLowAdjacentSeparation('#D6CCA6', '#CFB87C')).toBe(true)
    expect(contrastRatio('#FAF7F2', '#7B6F4B')).toBeGreaterThan(4.5)
    expect(pickAccessibleInk('#CFB87C')).toBe('#222222')
    expect(pickAccessibleInk('#332D25')).toBe('#FFFFFF')
    for (const color of ['#777777', '#757575', '#807162']) {
      expect(
        contrastRatio(pickAccessibleInk(color, '#1F1D1A', '#FAF8F4'), color)
      ).toBeGreaterThanOrEqual(4.5)
    }
  })
})
