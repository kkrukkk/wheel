/** Satin drawn like the seal: a fan of fine lines between the two edges of every fold. */
const FOLDS = 8
type Curve = readonly number[]
const loop: [Curve, Curve] = [
  [60, 35, 47, 14, 24, 0, 11, 8, 3, 41, 15, 47, 45, 44, 60, 38],
  [60, 36, 50, 27, 35, 17, 24, 20, 17, 34, 27, 37, 48, 39, 60, 37],
]
const tail: [Curve, Curve] = [
  [58, 38, 55, 56, 44, 72, 25, 84],
  [62, 40, 61, 60, 54, 78, 39, 93],
]

const curve = ([x, y, ...rest]: Curve) =>
  `M${x} ${y}C${rest.slice(0, 6).join(' ')}` +
  (rest.length > 6 ? `S${rest.slice(6, 10).join(' ')}S${rest.slice(10).join(' ')}` : '')
const fan = ([from, to]: [Curve, Curve], notch = 0) =>
  Array.from({ length: FOLDS }, (_, i) => {
    const share = i / (FOLDS - 1)
    const line = from.map((value, k) => value + (to[k]! - value) * share)
    // The ribbon is cut with a swallowtail.
    const cut = notch * (1 - Math.abs(share - 0.5) * 2)
    line[line.length - 2]! += cut * 0.8
    line[line.length - 1]! -= cut
    return curve(line.map((value) => Number(value.toFixed(2))))
  }).join('')

const end = 'M58 38C55 56 44 72 25 84L36 83.5L39 93C54 78 61 60 62 40Z'

/** The left half of the bow on a 120 × 96 field, and the knot that holds both halves. */
export const BOW = {
  satin: `${curve(loop[0])}Z${curve(loop[1])}Z${end}`,
  hollow: `${curve(loop[1])}Z`,
  threads: fan(loop) + fan(tail, 5),
  knot: 'M53 31c4-3 10-3 14 0 2 4 2 9 0 12-4 3-10 3-14 0-2-3-2-8 0-12Z',
}
