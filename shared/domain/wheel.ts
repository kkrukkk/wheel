import type { PresetId, WheelRimStyle } from '../constants/presets'

export type WheelTextMode = 'radial' | 'tangential' | 'auto'

interface WheelSectorArtwork {
  featured?: boolean
  id: string
  shortLabel: string
  shortSublabel?: string
  fullTitle?: string
  colorHex: string
  textColorHex?: string
  iconPath?: string | null
}

export interface WheelSectorInput extends WheelSectorArtwork {
  weight: number
  stockCap: number | null
  issuedCount: number
  status?: 'ACTIVE' | 'ARCHIVED'
}

export interface WheelSectorDisplay extends WheelSectorArtwork {
  isDepleted: boolean
  probabilityPct?: number
}

export interface VisibleWheelSector extends WheelSectorInput, WheelSectorDisplay {
  probabilityPct: number
}

export interface Point2D {
  x: number
  y: number
}

export interface SliceLabelLayout {
  x: number
  y: number
  rotationDeg: number
  textAnchor: 'start' | 'middle' | 'end'
  fontSize: number
  /** The size this wedge gives a short label; `fontSize` is below it only for a long one. */
  maxFontSize: number
  subFontSize: number
  lineHeight: number
  lines: string[]
  sublabel?: string
  mode: 'radial' | 'tangential'
}

/**
 * Converts 12-o'clock clockwise degrees into SVG Cartesian coordinates.
 * 0 deg = top center (12 o'clock), 90 deg = right center (3 o'clock).
 */
export function polarToXY(cx: number, cy: number, radius: number, deg: number): Point2D {
  const rad = (deg * Math.PI) / 180
  return {
    x: cx + radius * Math.sin(rad),
    y: cy - radius * Math.cos(rad),
  }
}

export function isSectorDepleted(
  sector: Pick<WheelSectorInput, 'stockCap' | 'issuedCount'>
): boolean {
  return sector.stockCap !== null && sector.issuedCount >= sector.stockCap
}

function isSectorEligible(sector: WheelSectorInput): boolean {
  if (sector.status === 'ARCHIVED') return false
  if (!Number.isFinite(sector.weight) || sector.weight < 1) return false
  return !isSectorDepleted(sector)
}

/**
 * Computes visible wheel sectors and normalized probabilities per INV-2.1 & INV-2.3.
 * Under AUTO_HIDE, if hiding depleted sectors would leave fewer than 2 slices (|E| === 1),
 * deterministically falls back to MARK_DEPLETED so the wheel never collapses to 1 slice.
 */
export function resolveVisibleWheelSectors<T extends WheelSectorInput>(
  sectors: T[],
  exhaustedMode: 'MARK_DEPLETED' | 'AUTO_HIDE' = 'MARK_DEPLETED'
): (T & VisibleWheelSector)[] {
  const active = sectors.filter((s) => s.status !== 'ARCHIVED')
  const eligible = active.filter(isSectorEligible)
  const totalWeight = eligible.reduce((sum, s) => sum + s.weight, 0)

  const shouldHideDepleted = exhaustedMode === 'AUTO_HIDE' && eligible.length >= 2
  const visible = shouldHideDepleted ? active.filter((s) => !isSectorDepleted(s)) : active

  return visible.map((sector) => {
    const depleted = isSectorDepleted(sector)
    const eligibleForDraw = !depleted && sector.weight >= 1 && totalWeight > 0
    return {
      ...sector,
      isDepleted: depleted,
      probabilityPct: eligibleForDraw ? (sector.weight / totalWeight) * 100 : 0,
    }
  })
}

/**
 * Builds an SVG `<path d>` for a pie sector spanning [startDeg, endDeg] (12-o'clock CW).
 */
export function buildSlicePath(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number
): string {
  const sweep = endDeg - startDeg
  if (sweep >= 359.99) {
    return `M ${cx} ${cy - radius} A ${radius} ${radius} 0 1 1 ${cx - 0.01} ${cy - radius} Z`
  }
  const start = polarToXY(cx, cy, radius, startDeg)
  const end = polarToXY(cx, cy, radius, endDeg)
  const largeArcFlag = sweep > 180 ? 1 : 0
  return [
    `M ${cx.toFixed(2)} ${cy.toFixed(2)}`,
    `L ${start.x.toFixed(2)} ${start.y.toFixed(2)}`,
    `A ${radius.toFixed(2)} ${radius.toFixed(2)} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`,
    'Z',
  ].join(' ')
}

/**
 * Wraps Cyrillic/Latin short wedge labels into 1..maxLines cleanly.
 */
export function wrapWedgeLabel(text: string, maxCharsPerLine: number, maxLines = 2): string[] {
  const clean = text.trim().replace(/\s+/g, ' ')
  if (!clean) return ['']
  if (clean.length <= maxCharsPerLine || maxLines <= 1) {
    return [
      clean.length > maxCharsPerLine
        ? `${clean.slice(0, Math.max(1, maxCharsPerLine - 1))}…`
        : clean,
    ]
  }

  const words = clean.split(' ')
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    if (!current) {
      if (word.length <= maxCharsPerLine) {
        current = word
      } else {
        lines.push(`${word.slice(0, maxCharsPerLine - 1)}-`)
        current = word.slice(maxCharsPerLine - 1)
      }
      continue
    }

    if (`${current} ${word}`.length <= maxCharsPerLine) {
      current = `${current} ${word}`
    } else {
      lines.push(current)
      current = word
      if (lines.length === maxLines - 1) {
        break
      }
    }
  }

  if (current) lines.push(current)

  const consumedCount = lines.join(' ').replace(/- /g, '').split(' ').length
  if (lines.length === maxLines && words.length > consumedCount) {
    const rest = words.slice(consumedCount).join(' ')
    const last = `${lines[maxLines - 1]} ${rest}`.trim()
    lines[maxLines - 1] =
      last.length > maxCharsPerLine ? `${last.slice(0, Math.max(1, maxCharsPerLine - 1))}…` : last
  } else if (lines.length > maxLines) {
    lines.length = maxLines
  }

  return lines.map((line, idx) => {
    if (idx === maxLines - 1 && line.length > maxCharsPerLine) {
      return `${line.slice(0, Math.max(1, maxCharsPerLine - 1))}…`
    }
    return line
  })
}

/** Average advance of a wedge label glyph in em (Geologica 600, measured 0.50–0.62 on prize words). */
const LABEL_CHAR_EM = 0.64
/** Below this many SVG units a label is unreadable on a phone wheel: shorten it instead. */
const MIN_LABEL_FONT = 12

/** Short hanging words («и», «в», «на»), never digits or prize values such as «5%» or «2». */
const HANGING_SHORT_WORD = /^\p{L}{1,2}$/u

/**
 * Shortens a label line to `maxChars` with an ellipsis. It ends on a whole word when that keeps
 * at least half of the line, and drops trailing short letter words («и», «на») without dropping
 * numbers or prize values («5%», «2 в 1»).
 */
function cutLabelLine(line: string, maxChars: number): string {
  const head = line.slice(0, Math.max(1, maxChars - 1))
  const wholeHead =
    line.length > head.length && line[head.length] === ' '
      ? head.trimEnd()
      : head.lastIndexOf(' ') > 0
        ? head.slice(0, head.lastIndexOf(' '))
        : ''
  if (!wholeHead) return `${head.trimEnd()}…`
  const words = wholeHead.split(' ')
  while (words.length > 1 && HANGING_SHORT_WORD.test(words[words.length - 1]!)) words.pop()
  const cut = words.join(' ')
  if (cut.length < Math.ceil(head.length * 0.5)) return `${head.trimEnd()}…`
  return `${cut}…`
}

/**
 * Fits a wedge label into a corridor of `corridor` SVG units. Words are never split: a line
 * takes the longest word (a single line takes the whole label), and the font shrinks from
 * `maxFont` until the longest line fits. Only a label that would need a font under the floor
 * is shortened with an ellipsis, then refitted to the shortened line.
 */
export function fitWedgeLabel(
  text: string,
  options: {
    maxFont: number
    corridor: number
    minCharsPerLine: number
    maxLines: number
    measure?: (line: string) => number
  }
): { lines: string[]; fontSize: number } {
  const clean = text.trim().replace(/\s+/g, ' ')
  const longestWord = Math.max(1, ...clean.split(' ').map((word) => word.length))
  const perLine =
    options.maxLines <= 1
      ? Math.max(1, clean.length)
      : Math.max(options.minCharsPerLine, longestWord)
  let lines = wrapWedgeLabel(clean, perLine, options.maxLines)
  const advance = options.measure ?? ((line: string) => line.length * LABEL_CHAR_EM)
  const fit = () => options.corridor / Math.max(1, ...lines.map(advance))
  let fitted = fit()
  if (fitted < MIN_LABEL_FONT) {
    const maxChars = Math.max(2, Math.floor(options.corridor / (LABEL_CHAR_EM * MIN_LABEL_FONT)))
    lines = lines.map((line) => (line.length > maxChars ? cutLabelLine(line, maxChars) : line))
    fitted = fit()
  }
  const fontSize = Math.max(MIN_LABEL_FONT, Math.min(options.maxFont, fitted))
  return { lines, fontSize: Math.round(fontSize * 10) / 10 }
}

/**
 * Computes elevated 2-tier SVG text placement (Nominal + Optional Descriptor).
 * - For 12-o'clock pointers with <=6 slices: tangential upright-at-top layout (reads dead
 *   horizontal under the top pointer with zero sideways tilt and zero post-spin flip snap).
 * - For 3-o'clock pointers with <=6 slices: centered radial corridor (reads 0 deg dead
 *   horizontal pointing into the 3-o'clock pointer, generous clearance from hub & rim).
 * - For >=8 slices: crisp outward-anchored radial layout with 180 deg left-hemisphere flip.
 */
export function computeSliceLabelLayout(params: {
  midDeg: number
  sliceCount: number
  label: string
  sublabel?: string
  baseRotationDeg?: number
  textMode?: WheelTextMode
  pointerPosition?: 'top' | 'right'
  cx?: number
  cy?: number
  outerRadius?: number
  hubRadius?: number
  diameter?: number
  measure?: (line: string) => number
}): SliceLabelLayout {
  const {
    midDeg,
    sliceCount,
    label,
    sublabel,
    baseRotationDeg = 0,
    textMode = 'auto',
    pointerPosition = 'top',
    cx = 250,
    cy = 250,
    outerRadius = 214,
    hubRadius = 46,
  } = params

  const minReadable = Math.ceil(
    (MIN_PHONE_LABEL_PX * 500) / (params.diameter ?? PHONE_WHEEL_DIAMETER)
  )
  const resolvedMode: 'radial' | 'tangential' =
    textMode === 'auto'
      ? sliceCount <= 6 && pointerPosition === 'top'
        ? 'tangential'
        : 'radial'
      : textMode

  const screenMid = (((midDeg + baseRotationDeg) % 360) + 360) % 360

  if (resolvedMode === 'tangential') {
    // 2-tier tangential arc block (monumental nominal + calm descriptor beneath)
    const isWordPrize = !/\d/.test(label) && label.length > 5
    const maxFont = Math.max(minReadable, sliceCount <= 3 ? 26 : isWordPrize ? 19 : 23)
    // Short descriptors can use the full second line without crowding the dividers.
    const subFontSize = sublabel && sublabel.length <= 9 ? 15 : 12
    const singleWord = isWordPrize && !/\s/.test(label) && !sublabel
    let labelRadius =
      hubRadius + (outerRadius - hubRadius) * (singleWord ? 0.61 : sublabel ? 0.6 : 0.56)
    // Keep tangential labels upright on both halves of the settled wheel.
    const rotationDeg = screenMid > 90 && screenMid < 270 ? midDeg + 180 : midDeg
    // The text runs across the wedge: its chord at the label radius, with a margin, is the room.
    const halfAngle = Math.PI / Math.max(2, sliceCount)
    let chord = 2 * labelRadius * Math.sin(halfAngle) * 0.84
    // Match Geologica 500's advance for single Cyrillic names before the font loads.
    const wordAdvance =
      singleWord && /^[А-ЯЁа-яё]+$/u.test(label) ? (line: string) => line.length * 0.6 : undefined
    const measure = params.measure ?? wordAdvance
    if (singleWord) {
      // For one line the corners are known. Keep each end clear of the
      // divider at its inner edge and the rim at its outer edge.
      const halfHeight = maxFont * 0.65
      const inset = 5
      if (measure && sliceCount >= 5) {
        // A short screen leaves less room for the disc. Move just the long names
        // out to a wider chord before falling back to a number. Leave the rim icon clear.
        const halfWidth = (measure(label) * minReadable) / 2
        const required = halfHeight + (halfWidth + inset) / Math.tan(halfAngle)
        labelRadius = Math.max(labelRadius, Math.min(required, outerRadius * 0.82))
      }
      const side = (labelRadius - halfHeight) * Math.tan(halfAngle)
      const rim = Math.sqrt(Math.max(0, outerRadius ** 2 - (labelRadius + halfHeight) ** 2))
      chord = Math.max(1, 2 * (Math.min(side, rim) - inset))
    }
    const pos = polarToXY(cx, cy, labelRadius, midDeg)
    const { lines, fontSize } = fitWedgeLabel(label, {
      measure,
      maxFont,
      corridor: chord,
      minCharsPerLine: sliceCount <= 4 ? 14 : 11,
      maxLines: 2,
    })
    return {
      x: pos.x,
      y: pos.y,
      rotationDeg,
      textAnchor: 'middle',
      fontSize,
      maxFontSize: maxFont,
      subFontSize,
      lineHeight: Math.round(fontSize * 1.15),
      lines,
      sublabel: sublabel ? wrapWedgeLabel(sublabel, 14, 1)[0] : undefined,
      mode: 'tangential',
    }
  }

  // Centered radial corridor for <=6 slices (e.g., 3-o'clock pointer -> 0 deg horizontal at winner)
  if (sliceCount <= 6) {
    const midRadius = hubRadius + (outerRadius - hubRadius) * 0.52
    const pos = polarToXY(cx, cy, midRadius, midDeg)
    const isLeftHemisphere = screenMid >= 180
    const rotationDeg = isLeftHemisphere ? midDeg + 90 : midDeg - 90
    const isWordPrize = !/\d/.test(label) && label.length > 5
    // Centred on the radius between the hub and the rim, with clearance at both ends.
    const halfRoom = Math.min(midRadius - (hubRadius + 14), outerRadius - 10 - midRadius)
    const maxFont = Math.max(minReadable, isWordPrize ? 19 : 22)
    const { lines, fontSize } = fitWedgeLabel(label, {
      measure: params.measure,
      maxFont,
      corridor: halfRoom * 2,
      minCharsPerLine: 11,
      maxLines: 3,
    })
    return {
      x: pos.x,
      y: pos.y,
      rotationDeg,
      textAnchor: 'middle',
      fontSize,
      maxFontSize: maxFont,
      subFontSize: 12,
      lineHeight: Math.round(fontSize * 1.15),
      lines,
      sublabel: sublabel ? wrapWedgeLabel(sublabel, 14, 1)[0] : undefined,
      mode: 'radial',
    }
  }

  // Dense 8–12 slice radial layout (outward-anchored with 180 deg left-hemisphere upright flip).
  // The label runs along the radius from the rim toward the hub, so its length is what limits it.
  const anchorRadius = outerRadius * 0.9
  const pos = polarToXY(cx, cy, anchorRadius, midDeg)
  const isLeftHemisphere = screenMid >= 180
  const rotationDeg = isLeftHemisphere ? midDeg + 90 : midDeg - 90
  const textAnchor = isLeftHemisphere ? 'start' : 'end'
  const maxFont = Math.max(minReadable, sliceCount <= 8 ? 20 : 18)
  const { lines, fontSize } = fitWedgeLabel(label, {
    measure: params.measure,
    maxFont,
    corridor: anchorRadius - (hubRadius + 14),
    minCharsPerLine: sliceCount <= 8 ? 11 : 12,
    maxLines: sliceCount <= 8 && maxFont <= 20 ? 2 : 1,
  })

  return {
    x: pos.x,
    y: pos.y,
    rotationDeg,
    textAnchor,
    fontSize,
    maxFontSize: maxFont,
    subFontSize: 9.5,
    lineHeight: Math.round(fontSize * 1.18),
    lines,
    mode: 'radial',
  }
}

/**
 * The one label layout a whole wheel uses. «Авто» reads across the wedges under a top pointer
 * with up to six prizes and along the radius otherwise, and also along the radius when reading
 * across would cut more names or leave more names cramped below MIN_PHONE_LABEL_PX (e.g.
 * «Биоревитализация», «Консультация»). Measured on the phone wheel geometry, so the page, the
 * OG card and the constructor's warning make the same choice.
 */
export function resolveWheelTextMode(params: {
  labels: string[]
  textMode?: WheelTextMode
  pointerPosition?: 'top' | 'right'
}): 'radial' | 'tangential' {
  const { labels, textMode = 'auto', pointerPosition = 'top' } = params
  if (labels.length === 2 && pointerPosition === 'top') return 'tangential'
  if (textMode !== 'auto') return textMode
  const sliceCount = labels.length
  if (sliceCount > 6 || pointerPosition !== 'top') return 'radial'
  const measureMode = (mode: 'radial' | 'tangential') => {
    let cuts = 0
    let cramped = 0
    for (const label of labels) {
      const m = measurePhoneWedgeLabel({
        label,
        sliceCount,
        pointerPosition,
        textMode: mode,
      })
      if (m.cut) cuts += 1
      if (m.cramped) cramped += 1
    }
    return { cuts, cramped }
  }
  const across = measureMode('tangential')
  if (across.cuts === 0 && across.cramped === 0) return 'tangential'
  const radial = measureMode('radial')
  if (radial.cuts < across.cuts && radial.cramped < across.cramped) return 'radial'
  if (radial.cuts === across.cuts && radial.cramped < across.cramped) return 'radial'
  return 'tangential'
}

/**
 * Every rim style shares one drawing with the pointer at 12 o'clock; the style picks only tones.
 * The live wheel, the OG card and the constructor's label check all read the pointer from here.
 */
export function wheelPointerPosition(): 'top' | 'right' {
  return 'top'
}

/** The only visual treatment of a featured gift. It has no effect on the draw. */
export const FEATURED_SECTOR = {
  ink: '#332317',
  swatch: '#CCAC7C',
  stroke: '#8D6A3B',
  stops: [
    [0, '#D6B788'],
    [0.42, '#F1DFBD'],
    [1, '#BFA071'],
  ],
} as const

/**
 * Rim tones for renderers that cannot read CSS tokens (the OG card). Keep in step with the
 * [data-wheel-rim] blocks in app/assets/css/tokens.css.
 */
const WHEEL_RIM_TONES = {
  architectural: {
    band: '#DDCBA0',
    bandLine: '#9E844F',
    disc: '#FBF9F5',
    divider: '#9C8E70',
    hubBg: '#FBF9F5',
    hubLine: '#A89A7B',
    hubInk: '#1F1D1A',
    pointerA: '#22201D',
    pointerB: '#45403A',
    pointerDot: '#7B6F4B',
    depleted: '#F2EFE8',
    depletedInk: '#59554C',
  },
  sculpted: {
    band: '#75664F',
    bandLine: '#D9CCAB',
    disc: '#FAF7F2',
    divider: '#B3A585',
    hubBg: '#FAF7F2',
    hubLine: '#B9A77F',
    hubInk: '#322920',
    pointerA: '#2B241D',
    pointerB: '#4A3F33',
    pointerDot: '#D6CCA6',
    depleted: '#EAE3D6',
    depletedInk: '#5F5447',
  },
  medallion: {
    band: '#2C261F',
    bandLine: '#B9A672',
    disc: '#231E19',
    divider: '#241F1A',
    hubBg: '#231E19',
    hubLine: '#B9A672',
    hubInk: '#F5EFE4',
    pointerA: '#F5EFE4',
    pointerB: '#D5C398',
    pointerDot: '#241F1A',
    depleted: '#463F36',
    depletedInk: '#D6CEBF',
  },
} as const

export function wheelRimTones(rim: WheelRimStyle, preset?: PresetId) {
  const base = WHEEL_RIM_TONES[rim] ?? WHEEL_RIM_TONES.architectural
  if (preset === 'warm-terracotta' && rim === 'sculpted') {
    return {
      ...base,
      band: '#5E4034',
      bandLine: '#E3CBB5',
      divider: '#B89A86',
      hubLine: '#C4A690',
      hubInk: '#2E221D',
      pointerA: '#2E221D',
      pointerB: '#4A3329',
      pointerDot: '#E3CBB5',
    }
  }
  if (preset === 'botanical-sage' && rim === 'architectural') {
    return {
      ...base,
      band: '#D3DACB',
      bandLine: '#7E8C74',
      divider: '#8C9782',
      hubBg: '#FAFBF7',
      hubLine: '#929F88',
      hubInk: '#1D251D',
      pointerDot: '#394F3E',
    }
  }
  if (preset === 'new-year-fir' && rim === 'medallion') {
    return {
      ...base,
      band: '#E6CD97',
      bandLine: '#967848',
      divider: '#B6A077',
      hubBg: '#FCF8EF',
      hubLine: '#AD8F53',
      hubInk: '#261F18',
      pointerA: '#29241F',
      pointerB: '#453F35',
      pointerDot: '#EFD7A4',
    }
  }
  return base
}

export function sectorSwatch(sector: { colorHex: string; featured?: boolean }) {
  return sector.featured ? FEATURED_SECTOR.swatch : sector.colorHex
}

/** form_first uses 84cqw on the reference 360 × 640 screen, before any preview scaling. */
export const PHONE_WHEEL_DIAMETER = Math.floor(360 * 0.84)

/** Smallest wedge label that still reads comfortably on that phone wheel, in CSS px. */
export const MIN_PHONE_LABEL_PX = 12

/**
 * How a prize name comes out on a 360px phone wheel: its size in CSS px, whether it had to be
 * cut, and whether shortening it would help (`cramped`: cut, or shrunk for its length below
 * MIN_PHONE_LABEL_PX). Same geometry as WheelSvg (outer radius 215, hub 47, no descriptor).
 */
export function measurePhoneWedgeLabel(params: {
  label: string
  sliceCount: number
  pointerPosition: 'top' | 'right'
  textMode?: WheelTextMode
}): { px: number; cut: boolean; cramped: boolean } {
  const layout = computeSliceLabelLayout({
    midDeg: 0,
    sliceCount: params.sliceCount,
    label: params.label,
    textMode: params.textMode,
    pointerPosition: params.pointerPosition,
    outerRadius: 215,
    hubRadius: 47,
  })
  const px = Math.round(((layout.fontSize * PHONE_WHEEL_DIAMETER) / 500) * 10) / 10
  const cut = layout.lines.some((line) => line.endsWith('…'))
  const shrunk = layout.fontSize < layout.maxFontSize - 0.05
  return { px, cut, cramped: cut || (shrunk && px < MIN_PHONE_LABEL_PX) }
}

/** Longest single word this wheel shows without cramping it, for the constructor hint. */
export function maxPhoneLabelChars(
  sliceCount: number,
  pointerPosition: 'top' | 'right',
  textMode: WheelTextMode = 'auto'
): number {
  let chars = 24
  while (chars > 2) {
    const { cramped } = measurePhoneWedgeLabel({
      label: 'о'.repeat(chars),
      sliceCount,
      pointerPosition,
      textMode,
    })
    if (!cramped) break
    chars -= 1
  }
  return chars
}

/**
 * Computes exact final clockwise rotation so the pointer lands inside the winning sector.
 * New draws carry a ratio in [0.20, 0.80]; the clamp to [0.15, 0.85] keeps any stored legacy
 * ratio inside the INV-1.3 band [0.12, 0.88].
 * pointerDeg: 0 = 12 o'clock, 90 = 3 o'clock.
 */
export function computeTargetRotationDeg(params: {
  currentDeg: number
  winIndex: number
  sliceCount: number
  landingOffsetRatio?: number
  pointerDeg?: number
  fullTurns?: number
}): number {
  const {
    currentDeg,
    winIndex,
    sliceCount,
    landingOffsetRatio = 0.5,
    pointerDeg = 0,
    fullTurns = 5,
  } = params

  const safeCount = Math.max(1, sliceCount)
  const sliceDeg = 360 / safeCount
  const clampedRatio = Math.min(0.85, Math.max(0.15, landingOffsetRatio))
  const targetLocalDeg = (winIndex + clampedRatio) * sliceDeg
  const desiredMod = (((pointerDeg - targetLocalDeg) % 360) + 360) % 360
  const currentMod = ((currentDeg % 360) + 360) % 360
  const deltaMod = (((desiredMod - currentMod) % 360) + 360) % 360

  return currentDeg + fullTurns * 360 + deltaMod
}

/**
 * Evaluates a CSS cubic-bezier(x1, y1, x2, y2) curve at normalized time u in [0, 1].
 */
export function cubicBezierY(u: number, x1: number, y1: number, x2: number, y2: number): number {
  if (u <= 0) return 0
  if (u >= 1) return 1

  const sampleX = (t: number) =>
    ((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t * t + 3 * x1 * t
  const sampleY = (t: number) =>
    ((1 - 3 * y2 + 3 * y1) * t + (3 * y2 - 6 * y1)) * t * t + 3 * y1 * t
  const sampleDX = (t: number) =>
    (3 * (1 - 3 * x2 + 3 * x1) * t + 2 * (3 * x2 - 6 * x1)) * t + 3 * x1

  let t = u
  for (let i = 0; i < 6; i++) {
    const err = sampleX(t) - u
    if (Math.abs(err) < 1e-6) return sampleY(t)
    const dx = sampleDX(t)
    if (Math.abs(dx) < 1e-6) break
    t = Math.min(1, Math.max(0, t - err / dx))
  }

  let lo = 0
  let hi = 1
  t = u
  for (let i = 0; i < 12; i++) {
    const x = sampleX(t)
    if (Math.abs(x - u) < 1e-5) break
    if (x < u) lo = t
    else hi = t
    t = 0.5 * (lo + hi)
  }

  return sampleY(t)
}
