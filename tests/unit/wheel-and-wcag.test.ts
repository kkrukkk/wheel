import { describe, expect, it } from 'vitest'
import {
  computeSliceLabelLayout,
  computeTargetRotationDeg,
  cubicBezierY,
  fitWedgeLabel,
  maxPhoneLabelChars,
  measurePhoneWedgeLabel,
  MIN_PHONE_LABEL_PX,
  resolveVisibleWheelSectors,
  resolveWheelTextMode,
  wrapWedgeLabel,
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

  it.each([250, 256, 280, 304])(
    'fits service names on a %ipx wheel without touching the rim',
    (diameter) => {
      for (const [label, width] of [
        ['Консультация', 86.04],
        ['Диагностика', 78.93],
      ] as const) {
        expect(
          measurePhoneWedgeLabel({ label, sliceCount: 6, pointerPosition: 'top' }).cramped
        ).toBe(false)
        const wedge = computeSliceLabelLayout({
          midDeg: 30,
          sliceCount: 6,
          label,
          pointerPosition: 'top',
          baseRotationDeg: -30,
          diameter,
          measure: () => width / 12,
        })
        expect(wedge.lines).toEqual([label])
        expect((wedge.fontSize * diameter) / 500).toBeGreaterThanOrEqual(MIN_PHONE_LABEL_PX)
        const radius = Math.hypot(wedge.x - 250, wedge.y - 250)
        const halfWidth = (width * wedge.fontSize) / 24
        const halfHeight = wedge.fontSize * 0.65
        expect(halfWidth + 4).toBeLessThan((radius - halfHeight) * Math.tan(Math.PI / 6))
        expect(Math.hypot(halfWidth, radius + halfHeight)).toBeLessThan(214)
      }
    }
  )

  it('keeps six-sector top and bottom labels upright and reads dense wedges toward the center', () => {
    const sixTopRight = computeSliceLabelLayout({
      midDeg: 30,
      sliceCount: 6,
      label: '6 000 ₽',
      sublabel: 'BELLARTI',
      pointerPosition: 'top',
      baseRotationDeg: -30,
    })
    expect(sixTopRight.mode).toBe('tangential')
    expect(sixTopRight.textAnchor).toBe('middle')
    expect(sixTopRight.rotationDeg).toBe(30)
    expect(sixTopRight.sublabel).toBe('BELLARTI')

    const sixBottomLeft = computeSliceLabelLayout({
      midDeg: 210,
      sliceCount: 6,
      label: '3 000 ₽',
      sublabel: 'инъекции',
      pointerPosition: 'top',
      baseRotationDeg: -30,
    })
    expect(sixBottomLeft.rotationDeg).toBe(390) // Upright after the wheel's resting rotation

    const rightSide = computeSliceLabelLayout({ midDeg: 45, sliceCount: 8, label: '6 000 ₽' })
    const leftSide = computeSliceLabelLayout({ midDeg: 225, sliceCount: 8, label: '6 000 ₽' })
    expect(rightSide.textAnchor).toBe('end')
    expect(leftSide.textAnchor).toBe('start')
    expect(leftSide.rotationDeg - rightSide.rotationDeg).toBe(360)

    const wrapped = wrapWedgeLabel('Биоревитализация лица', 13, 2)
    expect(wrapped.length).toBe(2)
    expect(wrapped.every((l) => l.length <= 13)).toBe(true)
  })

  it('evaluates cubic-bezier monotonic easing accurately for rAF tick sync', () => {
    expect(cubicBezierY(0, 0.12, 0.85, 0.18, 1)).toBe(0)
    expect(cubicBezierY(1, 0.12, 0.85, 0.18, 1)).toBe(1)
    const mid = cubicBezierY(0.5, 0.12, 0.85, 0.18, 1)
    expect(mid).toBeGreaterThan(0.75)
    expect(mid).toBeLessThan(0.98)
  })
})

describe('Wedge labels fit instead of breaking words', () => {
  it('never splits a word: the font shrinks until the longest word fits', () => {
    const fitted = fitWedgeLabel('Консультация', {
      maxFont: 19,
      corridor: 120,
      minCharsPerLine: 8,
      maxLines: 2,
    })
    expect(fitted.lines).toEqual(['Консультация'])
    expect(fitted.fontSize).toBeLessThan(19)
    expect(fitted.fontSize).toBeGreaterThanOrEqual(12)
  })

  it('keeps the largest size when the label fits, and wraps between words only', () => {
    const short = fitWedgeLabel('6 000 ₽', {
      maxFont: 22,
      corridor: 200,
      minCharsPerLine: 11,
      maxLines: 2,
    })
    expect(short).toEqual({ lines: ['6 000 ₽'], fontSize: 22 })

    const twoWords = fitWedgeLabel('Чистка лица', {
      maxFont: 19,
      corridor: 120,
      minCharsPerLine: 6,
      maxLines: 2,
    })
    expect(twoWords.lines).toEqual(['Чистка', 'лица'])
  })

  it('cuts with an ellipsis only below the readable floor', () => {
    const cut = fitWedgeLabel('Биоревитализацияпрофессиональная', {
      maxFont: 17,
      corridor: 120,
      minCharsPerLine: 12,
      maxLines: 1,
    })
    expect(cut.fontSize).toBeGreaterThanOrEqual(12)
    expect(cut.fontSize).toBeLessThanOrEqual(13)
    expect(cut.lines[0]!.endsWith('…')).toBe(true)
    expect(cut.lines[0]!.includes('-')).toBe(false)
  })

  it('shrinks a one-line label before cutting it, keeps prize values, and refits cut lines', () => {
    const dense = (label: string) =>
      computeSliceLabelLayout({
        midDeg: 15,
        sliceCount: 12,
        label,
        outerRadius: 215,
        hubRadius: 47,
      })
    expect(dense('Пилинг в подарок').lines).toEqual(['Пилинг в подарок'])
    expect(dense('Консультация косметолога').lines).toEqual(['Консультация…'])
    expect(dense('Массаж лица и декольте').lines).toEqual(['Массаж лица…'])
    // Word-boundary cutting drops hanging «на»/«в», never numeric values like «5%» or «2 в 1».
    expect(dense('Скидка 5% на эпиляцию').lines).toEqual(['Скидка 5%…'])
    expect(dense('Скидка 7% на всё лечение').lines).toEqual(['Скидка 7% на всё…'])
    expect(dense('Пилинг 2 в 1 в подарок').lines).toEqual(['Пилинг 2 в 1…'])
    // A shortened cut line refits cleanly instead of staying crushed at the 12-unit floor.
    const discount15 = dense('Скидка 15% на уход')
    expect(discount15.lines).toEqual(['Скидка 15%…'])
    expect(discount15.fontSize).toBe(18.8)
  })

  it('keeps a level top line unless reading along the radius actually improves legibility', () => {
    const short = ['6 000 ₽', '4 000 ₽', 'Массаж', '3 000 ₽', '−10%', '1 500 ₽']
    expect(resolveWheelTextMode({ labels: short })).toBe('tangential')
    expect(resolveWheelTextMode({ labels: short, pointerPosition: 'right' })).toBe('radial')
    expect(resolveWheelTextMode({ labels: [...short, 'Пилинг'] })).toBe('radial')

    const service = ['Биоревитализация лица', ...short.slice(1)]
    expect(resolveWheelTextMode({ labels: service })).toBe('tangential')
    // If neither direction fits, the mobile renderer uses a numbered key and keeps the top horizontal.
    const consultation = ['Консультация', ...short.slice(1)]
    expect(resolveWheelTextMode({ labels: consultation })).toBe('tangential')
    expect(resolveWheelTextMode({ labels: ['A', 'B'], textMode: 'radial' })).toBe('tangential')
    // The admin's explicit choice always wins.
    expect(resolveWheelTextMode({ labels: service, textMode: 'tangential' })).toBe('tangential')
  })

  it('reports how a prize name reads on a 360px phone wheel', () => {
    const roomy = measurePhoneWedgeLabel({
      label: '6 000 ₽',
      sliceCount: 6,
      pointerPosition: 'top',
    })
    expect(roomy.cut).toBe(false)
    expect(roomy.px).toBeGreaterThanOrEqual(MIN_PHONE_LABEL_PX)

    const cramped = measurePhoneWedgeLabel({
      label: 'Биоревитализация',
      sliceCount: 12,
      pointerPosition: 'top',
    })
    expect(cramped.px).toBeLessThan(MIN_PHONE_LABEL_PX)
    expect(cramped.cramped).toBe(true)

    // A short service name on the sculpted rim is sized by the wheel, not by its length.
    const sculpted = measurePhoneWedgeLabel({
      label: 'Массаж',
      sliceCount: 6,
      pointerPosition: 'right',
    })
    expect(sculpted.cramped).toBe(false)
    expect(sculpted.px).toBeGreaterThanOrEqual(MIN_PHONE_LABEL_PX)
    const denseSculpted = measurePhoneWedgeLabel({
      label: 'M22',
      sliceCount: 12,
      pointerPosition: 'right',
    })
    expect(denseSculpted.cramped).toBe(false)

    // The hint never suggests a length that would itself be cramped.
    const limit = maxPhoneLabelChars(12, 'top')
    const atLimit = measurePhoneWedgeLabel({
      label: 'о'.repeat(limit),
      sliceCount: 12,
      pointerPosition: 'top',
    })
    expect(atLimit.cramped).toBe(false)
    expect(limit).toBeGreaterThanOrEqual(8)
    expect(maxPhoneLabelChars(12, 'right')).toBeGreaterThanOrEqual(8)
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
