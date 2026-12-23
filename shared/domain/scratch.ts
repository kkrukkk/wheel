import { typo } from './typography'
import { mixHex } from './wcag'

export const SCRATCH_FIELDS = 9

const ring = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`

/** Line drawings for the fields without a gift, 48 × 48. No two on one card are alike. */
export const SCRATCH_SIGNS = {
  drop: 'M24 6S11 21 11 30a13 13 0 0 0 26 0C37 21 24 6 24 6ZM17 31a7 7 0 0 0 5 6',
  leaf: 'M12 37C7 20 20 9 40 8 41 28 30 42 12 37ZM8 42C15 31 22 24 31 17',
  flower:
    ring(24, 24, 4) +
    ring(24, 12.5, 7) +
    ring(35, 20.5, 7) +
    ring(31, 33.5, 7) +
    ring(17, 33.5, 7) +
    ring(13, 20.5, 7),
  star: 'M24 5C25.6 17 31 22.4 43 24 31 25.6 25.6 31 24 43 22.4 31 17 25.6 5 24 17 22.4 22.4 17 24 5Z',
  pearl: ring(24, 24, 15) + 'M15 23a9 9 0 0 1 7-8',
  crystal: 'M15 9h18l8 11-17 20L7 20ZM7 20h34M15 9l9 31 9-31',
} as const
type ScratchSign = keyof typeof SCRATCH_SIGNS

/** The metal over the fields, warmed or cooled by the paper of the card. Stops of a 128° gradient. */
export const scratchFoil = (paper: string) =>
  (
    [
      [0, '#CFA35B'],
      [0.38, '#FBEABF'],
      [0.66, '#DFB872'],
      [1, '#F3D9A0'],
    ] as const
  ).map(([offset, color]) => [offset, mixHex(color, paper, 0.12)] as const)
export type ScratchField = { gift: string; won: boolean } | { sign: ScratchSign }

/** What the guest reads on a field: two prizes with one name count as the same gift. */
const name = (label: string) =>
  typo(label.trim())
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u200b]+/gu, '')
    .replace(/[–−]/g, '-')

/** A small repeatable generator (mulberry32). It only arranges a card: the server drew the gift. */
function sequence(seed: string) {
  let state = 2166136261
  for (const char of seed) state = Math.imul(state ^ char.codePointAt(0)!, 16777619)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Lays out nine fields around the gift that has already been drawn. It lies on three of them, one
 * in every row and column. Up to three other gifts appear once each, so nothing ever looks like a
 * near miss. The rest are drawings. The same draw always gives the same card.
 */
export function dealScratchCard(won: string, others: string[], seed: string): ScratchField[] {
  const random = sequence(seed)
  const shuffle = <T>(items: readonly T[]) => {
    const result = [...items]
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[result[i], result[j]] = [result[j]!, result[i]!]
    }
    return result
  }
  const columns = shuffle([0, 1, 2])
  const winning = new Set(columns.map((column, row) => row * 3 + column))

  const seen = new Set([name(won)])
  const once = shuffle(others)
    .filter((label) => !seen.has(name(label)) && seen.add(name(label)))
    .slice(0, 3)
  const signs = shuffle(Object.keys(SCRATCH_SIGNS) as ScratchSign[]).slice(
    0,
    SCRATCH_FIELDS - 3 - once.length
  )
  const rest = shuffle<ScratchField>([
    ...once.map((gift) => ({ gift, won: false })),
    ...signs.map((sign) => ({ sign })),
  ])
  return Array.from({ length: SCRATCH_FIELDS }, (_, index) =>
    winning.has(index) ? { gift: won, won: true } : rest.pop()!
  )
}
