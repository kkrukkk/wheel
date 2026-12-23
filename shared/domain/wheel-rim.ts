import type { WheelRimStyle } from '../constants/presets'
import { polarToXY, WHEEL } from './wheel'

const { centre, ring, disc } = WHEEL
const middle = (ring + disc) / 2

/** A dashed circle makes evenly spaced radial cuts without hundreds of SVG elements. */
function cuts(count: number, length: number, width: number, opacity: number) {
  const period = (2 * Math.PI * middle) / count
  return {
    length,
    dash: width + ' ' + (period - width).toFixed(4),
    offset: width / 2,
    opacity,
  }
}

const notches = [cuts(72, 4, 1.4, 0.72), cuts(24, 9, 2, 1)]
const brushed = [cuts(300, 10, 1.6, 0.32), cuts(300, 6, 2.6, 0.15)]

function point(radius: number, angle: number) {
  const { x, y } = polarToXY(centre, centre, radius, angle)
  return x.toFixed(1) + ' ' + y.toFixed(1)
}

/** Two interlaced threads, tangent at the join. The engraving stays inside the 15-unit rim. */
function filigree() {
  const start = point(middle, 0)
  let path = ''
  for (const side of [-1, 1]) {
    path += 'M' + start
    for (let i = 0; i < 60; i++) {
      const height = side * (i % 2 ? -9 : 9)
      path += 'Q' + point(middle + height, i * 6 + 3) + ' ' + point(middle, (i + 1) * 6)
    }
    path += 'Z'
  }
  return path
}
const threads = filigree()

/** At zero rotation a sector starts at twelve o'clock. The preview and cover rotate by half a sector. */
export function rimDetails(style: WheelRimStyle, sectorCount: number) {
  const beads = style === 'pearls' ? 12 : style === 'medallion' ? sectorCount : 0
  return {
    middle,
    cuts: style === 'notches' ? notches : style === 'brushed' ? brushed : [],
    thread: style === 'filigree' ? threads : undefined,
    studs: Array.from({ length: beads }, (_, i) => {
      const { x, y } = polarToXY(centre, centre, middle, (360 * i) / beads)
      return { x: x.toFixed(2), y: y.toFixed(2), r: style === 'pearls' ? 4.3 : 3.2 }
    }),
  }
}
