import { describe, expect, it } from 'vitest'
import { letGo, pullBack } from '../../app/utils/wheelTurn'
import { dealScratchCard, SCRATCH_FIELDS } from '../../shared/domain/scratch'
import { computeTargetRotationDeg } from '../../shared/domain/wheel'

const GIFTS = [
  '6 000 ₽',
  '4 000 ₽',
  'Массаж',
  '3 000 ₽',
  '−10%',
  '1 500 ₽',
  '−20%',
  'Маска',
  '1 000 ₽',
  '−5%',
  'Уход для рук',
  '2 500 ₽',
]

describe('the scratch card', () => {
  it('always holds exactly three of the drawn gift and never a pair of another one', () => {
    for (let count = 2; count <= 12; count++)
      for (let won = 0; won < count; won++)
        for (let seed = 0; seed < 40; seed++) {
          const card = dealScratchCard(GIFTS[won]!, GIFTS.slice(0, count), `s${won}:${seed / 40}`)
          expect(card).toHaveLength(SCRATCH_FIELDS)
          const winning = card.flatMap((field, i) => ('won' in field && field.won ? [i] : []))
          expect(winning.map((i) => Math.floor(i / 3))).toEqual([0, 1, 2])
          expect(new Set(winning.map((i) => i % 3)).size).toBe(3)
          expect(winning.every((i) => (card[i] as { gift: string }).gift === GIFTS[won])).toBe(true)
          const rest = card
            .filter((_, i) => !winning.includes(i))
            .map((field) => ('gift' in field ? field.gift : field.sign))
          expect(new Set(rest).size).toBe(rest.length)
          expect(rest).not.toContain(GIFTS[won])
        }
  })

  it('compares gifts by the words on the field, and one draw always gives one card', () => {
    const others = ['Массаж', ' массаж', 'Маска', 'маска ']
    const card = dealScratchCard('Массаж', others, 'a0.4')
    expect(card.filter((field) => 'gift' in field)).toHaveLength(4)
    expect(dealScratchCard('Массаж', others, 'a0.4')).toEqual(card)
  })
})

describe('the turn of the wheel', () => {
  it('passes the last divider on the move and settles inside 12–88 % of the wedge', () => {
    for (let count = 2; count <= 12; count++)
      for (const ratio of [0, 0.15, 0.2, 0.5, 0.8, 0.85, 1]) {
        const wedge = 360 / count
        const from = -wedge / 2
        const to = computeTargetRotationDeg({
          currentDeg: from,
          winIndex: count - 1,
          sliceCount: count,
          landingOffsetRatio: ratio,
          fullTurns: count > 8 ? 3 : 4,
        })
        const turn = letGo(from, to, wedge)
        expect(turn.at(0)).toBeCloseTo(from)
        expect(turn.at(turn.duration)).toBeCloseTo(to)
        const inWedge = (angle: number) => ((((-angle % 360) + 360) % 360) / wedge) % 1
        let entered = 0
        for (let ms = 1; ms <= turn.duration; ms++)
          if (Math.floor(turn.at(ms) / wedge) !== Math.floor(turn.at(ms - 1) / wedge)) entered = ms
        expect((turn.at(entered) - turn.at(entered - 1)) * 1000).toBeGreaterThan(20)
        // Once it slows below a crawl it is already well inside the winning wedge.
        for (let ms = entered; ms <= turn.duration; ms++) {
          if ((turn.at(ms) - turn.at(ms - 1)) * 1000 > 8) continue
          expect(inWedge(turn.at(ms))).toBeGreaterThanOrEqual(0.12)
          expect(inWedge(turn.at(ms))).toBeLessThanOrEqual(0.88)
        }
      }
  })

  it('is held back a little while the server answers', () => {
    const hold = pullBack(30)
    expect(hold.at(0)).toBe(30)
    expect(hold.at(320)).toBeLessThan(20)
    expect(hold.at(60_000)).toBe(16)
  })
})
