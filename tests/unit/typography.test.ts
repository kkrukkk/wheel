import { describe, expect, it } from 'vitest'
import {
  formatPrizeChance,
  formatPrizeHeading,
  formatRuPercent,
} from '../../shared/constants/presets'
import { typo, prizeRest } from '../../shared/domain/typography'
import { prizeLimits, prizeSubtitle } from '../../shared/domain/public-terms'

it('keeps the service details and both limits on screen and on the downloaded voucher', () => {
  const gift = {
    shortLabel: 'Уход',
    fullTitle: 'Программа ухода: диагностика и маска',
    serviceLine: 'программа ухода',
  }
  expect(prizeSubtitle(gift)).toBe(gift.fullTitle)
  expect(prizeSubtitle({ ...gift, serviceLine: 'на два посещения' })).toBe('на два посещения')
  expect(prizeLimits({ minCheckRub: 8000, maxDiscountRub: 2000 })).toEqual([
    'При чеке от 8 000 ₽',
    'Скидка до 2 000 ₽',
  ])
})

it('drops the gift name line when the heading and subtitle already say it', () => {
  const consultation = {
    shortLabel: 'Консультация',
    fullTitle: 'Консультация косметолога с планом ухода в подарок',
    serviceLine: 'консультация косметолога с планом ухода в подарок',
    benefitLabel: 'Консультация косметолога',
  }
  expect(prizeLimits(consultation)).toEqual([])
  // A different wording still tells the guest something new.
  expect(prizeLimits({ ...consultation, benefitLabel: 'Массаж лица 45 мин' })).toEqual([
    'Массаж лица 45 мин',
  ])
  // Without the heading (the desk card) the name stays.
  expect(prizeLimits({ benefitLabel: 'Консультация косметолога' })).toEqual([
    'Консультация косметолога',
  ])
})

it('shows the desk discount once and preserves distinct percentages', () => {
  expect(formatPrizeHeading('−10%', 'Скидка 10 % на уход')).toBe('Скидка 10 % на уход')
  expect(formatPrizeHeading('−5%', 'Пилинг 15%')).toBe('−5% — Пилинг 15%')
})

const NBSP = ' '

it('omits a repeated gift heading only at a complete word boundary', () => {
  expect(prizeRest('Консультация', 'консультация косметолога с планом ухода')).toBe(
    'косметолога с планом ухода'
  )
  expect(prizeRest('1 000 ₽', 'Сертификат 1 000 ₽ на уход')).toBe('на уход')
  expect(prizeRest('Массаж', 'Массажный комплекс')).toBe('Массажный комплекс')
  expect(prizeRest('Массаж', '45 минут авторского массажа')).toBe('45 минут авторского массажа')
})

describe('typo', () => {
  it('returns an empty string for empty input', () => {
    expect(typo('')).toBe('')
    expect(typo(null)).toBe('')
    expect(typo(undefined)).toBe('')
  })

  it('keeps thousands groups and units together', () => {
    expect(typo('до 6 000 ₽')).toBe(`до${NBSP}6${NBSP}000${NBSP}₽`)
    expect(typo('Скидка 10 %')).toBe(`Скидка 10${NBSP}%`)
    expect(typo('45 минут')).toBe('45 минут')
  })

  it('binds short words forward, including two in a row', () => {
    expect(typo('и в клинике')).toBe(`и${NBSP}в${NBSP}клинике`)
    expect(typo('Запишитесь на консультацию')).toBe(`Запишитесь на${NBSP}консультацию`)
  })

  it('keeps a day with its month and a time with its zone', () => {
    expect(typo('до 31 декабря 2026')).toBe(`до${NBSP}31${NBSP}декабря 2026`)
    expect(typo('23:59 МСК')).toBe(`23:59${NBSP}МСК`)
  })

  it('never breaks the clinic name and keeps a dash on the previous line', () => {
    expect(typo('Re’Me Clinic')).toBe(`Re’Me${NBSP}Clinic`)
    expect(typo('Подарок — сертификат')).toBe(`Подарок${NBSP}— сертификат`)
  })

  it('does not touch words that only start like a short word', () => {
    expect(typo('Вагон')).toBe('Вагон')
    expect(typo('Иван')).toBe('Иван')
  })
})

it('keeps tiny eligible probabilities distinct from depletion and certainty', () => {
  expect(formatPrizeChance(0)).toBe('0 %')
  expect(formatPrizeChance(0.001)).toBe('<0,1 %')
  expect(formatPrizeChance(1 / 3)).toBe('0,3 %')
  expect(formatPrizeChance(99.999)).toBe('>99,9 %')
  expect(formatPrizeChance(100)).toBe('100 %')
})

describe('formatRuPercent', () => {
  it('uses a decimal comma, one decimal at most and a non-breaking space', () => {
    expect(formatRuPercent(57.7)).toBe(`57,7${NBSP}%`)
    expect(formatRuPercent(66.666)).toBe(`66,7${NBSP}%`)
    expect(formatRuPercent(100)).toBe(`100${NBSP}%`)
    expect(formatRuPercent('3.3')).toBe(`3,3${NBSP}%`)
  })

  it('shows a dash for values that are not numbers', () => {
    expect(formatRuPercent(Number.NaN)).toBe('—')
    expect(formatRuPercent('abc')).toBe('—')
  })
})

describe('typo: law numbers and phones', () => {
  it('binds «152-ФЗ» with a non-breaking hyphen', () => {
    expect(typo('(152-ФЗ)')).toBe('(152‑ФЗ)')
  })

  it('keeps a Russian phone on one line', () => {
    expect(typo('+7 (915) 600-94-86')).toBe(`+7${NBSP}(915)${NBSP}600‑94‑86`)
  })
})

describe('typo: Latin-Russian compounds', () => {
  it('keeps «RF-лифтинг» on one line', () => {
    expect(typo('RF-лифтинг')).toBe('RF‑лифтинг')
  })
})
