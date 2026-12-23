import type { CampaignPalette, WheelRimStyle, WheelTones } from '../constants/presets'
import {
  circle,
  noteLinings,
  noteRoom,
  wedgeLabel,
  type Inside,
  type WedgeLabel,
} from './lettering'
import { typo } from './typography'
import { contrastRatio, mixHex } from './wcag'

interface WheelSectorArtwork {
  featured?: boolean
  id: string
  shortLabel: string
  shortSublabel?: string
  fullTitle?: string
  colorHex: string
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

/** The one drawing every renderer shares: the page, the cabinet thumbnails and the link cover. */
export const WHEEL = {
  /** The side of the drawing. Every other number is in the same units. */
  size: 500,
  centre: 250,
  /** The outer edge of the ring, the edge of the wedges and the hub. */
  ring: 249,
  disc: 234,
  hub: 42.5,
} as const

/** The pointer in a 24 × 34 box: a pendant drop with its tip at the bottom. */
export const POINTER_PATH = 'M12 33C9 27 3 20.5 3 13a9 9 0 0 1 18 0c0 7.5-6 14-9 20z'
/** The light on its left side. */
export const POINTER_GLINT = 'M7 13.2a5.2 5.2 0 0 1 3.6-5'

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

/** The page gives the wheel 88cqw. This is its diameter on the narrowest supported phone. */
export const PHONE_WHEEL_DIAMETER = Math.round(360 * 0.88)

/** The smallest type on that phone's wheel, in CSS px: a long prize name and every note. */
export const MIN_WHEEL_TYPE_PX = 11.5
const smallestType = (MIN_WHEEL_TYPE_PX * WHEEL.size) / PHONE_WHEEL_DIAMETER

/** «6 000 ₽», «−10%»: a bare amount, unlike «Скидка 15% на уход». */
const AMOUNT = /^[−–+-]?\s*\d[\d\s.,]*(₽|%)?$/u

/** How the names lie: across the wedge, along its radius, or level at any angle of the wheel. */
export const WHEEL_TEXT_MODES = ['auto', 'tangential', 'radial', 'upright'] as const
export type WheelTextMode = (typeof WHEEL_TEXT_MODES)[number]
type LabelMode = Exclude<WheelTextMode, 'auto'>

export const wheelTextModeLabels: Record<WheelTextMode, string> = {
  auto: 'Авто',
  tangential: 'Поперёк',
  radial: 'Вдоль',
  upright: 'Ровно',
}

export interface WheelLabel extends WedgeLabel, Point2D {
  mode: LabelMode
  /** The middle of the wedge, clockwise from the top of the disc. */
  middle: number
  /** Room kept for an uploaded picture above the title, in the units of the drawing. */
  icon: number
  /** The largest note that still touches no divider. */
  noteMax: number
}

type LabelledSector = Pick<WheelSectorDisplay, 'shortLabel' | 'shortSublabel' | 'iconPath'> & {
  isDepleted?: boolean
}

/** The part of the wedge's circle a level label is set in; the rest is air beside the dividers. */
const LABEL_SHARE = 0.955

/**
 * A level label lives in the largest circle its wedge holds: whatever the angle of the wheel, the
 * words never touch a divider, the rim or the hub.
 */
export function wheelLabelCircle(count: number) {
  const half = Math.PI / Math.max(2, count)
  const reach = WHEEL.disc * 0.96
  const radius =
    LABEL_SHARE *
    Math.min((reach - WHEEL.hub - 4) / 2, (reach * Math.sin(half)) / (1 + Math.sin(half)))
  return { radius, orbit: reach - radius }
}

/**
 * The wedge itself, for a label that turns with the disc. A label that would be upside down is
 * turned over, so a block across the wedge has to fit both ways.
 */
function wedgeRoom(
  count: number,
  mode: 'tangential' | 'radial',
  orbit: number,
  margin = 6
): Inside {
  const half = Math.PI / Math.max(2, count)
  // A name along the radius ends under the pointer: it stops short of the tip.
  const reach = WHEEL.disc - margin - (mode === 'radial' ? 12 : 0)
  const free = (along: number, aside: number) =>
    along >= WHEEL.hub + margin &&
    Math.hypot(along, aside) <= reach &&
    along * Math.sin(half) - aside * Math.cos(half) >= margin
  return (width, top, bottom) => {
    const edge = Math.max(Math.abs(top), Math.abs(bottom))
    return mode === 'radial'
      ? free(orbit - width / 2, edge) && free(orbit + width / 2, edge)
      : free(orbit - edge, width / 2) && free(orbit + edge, width / 2)
  }
}

function layout(count: number, mode: LabelMode) {
  const { radius, orbit } = wheelLabelCircle(count)
  if (mode === 'upright')
    return {
      orbit,
      inside: circle(radius),
      loose: circle(radius / LABEL_SHARE),
      amount: radius * 0.62,
      word: radius * 0.5,
      wordFloor: radius * 0.34,
      icon: radius * 0.5,
    }
  const place = LABEL_ORBITS[mode](count)
  return {
    orbit: place,
    inside: wedgeRoom(count, mode, place),
    loose: wedgeRoom(count, mode, place, 3),
    amount: 46,
    word: 36,
    wordFloor: 24,
    icon: radius * 0.5,
  }
}

/** Where the centre of a label stands between the hub and the rim: where real names come out largest. */
const LABEL_ORBITS = {
  tangential: (count: number) => Math.min(186, 108 + 11 * count),
  radial: (count: number) => (count > 8 ? 146 : 138),
}

function setLabels(sectors: LabelledSector[], mode: LabelMode): WheelLabel[] {
  const { orbit, inside, loose, amount, word, wordFloor, icon } = layout(sectors.length, mode)
  const noteSize = Math.max(smallestType, wheelLabelCircle(sectors.length).radius * 0.2)

  const fit = (index: number, max: number) => {
    const sector = sectors[index]!
    const title = typo(sector.shortLabel.trim())
    const above = sector.iconPath ? icon : 0
    const plain = wedgeLabel(title, { inside, max, readable: smallestType, above })
    const text = sector.isDepleted ? 'разобран' : sector.shortSublabel?.trim()
    if (!text || sector.iconPath) return plain
    // The note explains the amount: drop it only when the title would become much smaller for it.
    const floor = Math.max(smallestType, plain.size * 0.62)
    return (
      noteLinings(typo(text))
        .map((lines) =>
          wedgeLabel(title, {
            inside,
            max,
            readable: smallestType,
            note: { lines, size: noteSize },
          })
        )
        .filter(({ size }) => size >= floor)
        .reduce<WedgeLabel | undefined>(
          (best, next) => (best && next.size < best.size * 1.15 ? best : next),
          undefined
        ) ?? plain
    )
  }

  const amounts = sectors.map(({ shortLabel }) => AMOUNT.test(shortLabel.trim()))
  const free = sectors.map((_, index) => fit(index, amounts[index] ? amount : word))
  const smallest = (isAmount: boolean) =>
    Math.min(...free.filter((_, index) => amounts[index] === isAmount).map(({ size }) => size))
  const amountSize = smallest(true)
  // Words may differ in size, but a short one never outshouts the longest name or the amounts.
  const wordSize = Math.min(amountSize, Math.max(wordFloor, smallest(false) * 1.3))

  return free.map((label, index) => {
    const max = amounts[index] ? amountSize : wordSize
    const fitted = label.size > max ? fit(index, max) : label
    const middle = ((index + 0.5) * 360) / sectors.length
    return {
      ...fitted,
      ...polarToXY(WHEEL.centre, WHEEL.centre, orbit, middle),
      mode,
      middle,
      icon: sectors[index]!.iconPath ? icon : 0,
      noteMax: noteRoom(fitted, loose),
    }
  })
}

const tooSmall = ({ size }: WedgeLabel) => size < smallestType
const broken = ({ lines }: WedgeLabel) => lines.some((line) => line.endsWith('-'))

/**
 * Amounts share one size, so no prize looks more important than another. «Авто» sets the names
 * across the wedge as long as they stay whole and readable there, and along the radius otherwise.
 */
export function wheelLabels(sectors: LabelledSector[], mode: WheelTextMode = 'auto'): WheelLabel[] {
  if (mode !== 'auto') return setLabels(sectors, mode)
  if (sectors.length > 6) return setLabels(sectors, 'radial')
  const across = setLabels(sectors, 'tangential')
  const flaws = (labels: WheelLabel[]) =>
    labels.filter((label) => tooSmall(label) || broken(label)).length
  if (sectors.length === 2 || !flaws(across)) return across
  const along = setLabels(sectors, 'radial')
  return flaws(along) < flaws(across) ? along : across
}

/** The turn of a label on the disc while the wheel rests at `wheel` degrees: never upside down. */
export function labelTurn({ mode, middle }: WheelLabel, wheel: number) {
  if (mode === 'upright') return 0
  const angle = ((middle + wheel) * Math.PI) / 180
  if (mode === 'tangential') return middle + (Math.cos(angle) < -0.01 ? 180 : 0)
  return middle - 90 + (Math.sin(angle) < -0.01 ? 180 : 0)
}

/** Prize names that come out smaller than MIN_WHEEL_TYPE_PX on a 360 px phone. */
export function crampedLabels<T extends { shortLabel: string }>(
  sectors: T[],
  mode?: WheelTextMode
): T[] {
  const labels = wheelLabels(sectors, mode)
  return sectors.filter((_, index) => tooSmall(labels[index]!))
}

/** Engraving and beads use the contrasting edge colour of the same metal. */
export function wheelMetal(palette: CampaignPalette, rim: WheelRimStyle) {
  const light = rim === 'sculpted' || rim === 'brushed'
  return {
    ring: light ? palette.line : palette.deep,
    edge: light ? palette.deep : palette.line,
    divider: palette.line,
    pointer: palette.line,
    pointerEdge: light ? palette.deep : mixHex(palette.deep, palette.line, 0.12),
    hub: palette.deep,
    hubInk: palette.deepInk,
    depleted: mixHex(palette.paper, palette.paperInk, 0.12),
    depletedInk: palette.paperSoft,
    /** A warm veil over the prizes the wheel passed by. */
    veil: contrastRatio(palette.line, palette.paper) < 4 ? palette.line : palette.deep,
  }
}

/** Light, middle and warm in turn. The last wedge is deep, so the wheel has one clear accent. */
export function wheelColors(tones: WheelTones, count: number) {
  return Array.from({ length: count }, (_, index) =>
    count > 1 && index === count - 1 ? tones[3] : tones[index % 3]!
  )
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

export function sectorSwatch(sector: { colorHex: string; featured?: boolean }) {
  return sector.featured ? FEATURED_SECTOR.swatch : sector.colorHex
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
