import { describe, expect, it } from 'vitest'
import { operationDates, reportDates } from '../../app/utils/analyticsReport'
import {
  MIN_AUTO_CODE_RANDOM_LENGTH,
  UNAMBIGUOUS_CODE_ALPHABET,
} from '../../shared/constants/domain'
import { formatDateRangeCompact } from '../../shared/constants/presets'
import {
  canExtendOrVoidEntitlement,
  canUnredeemEntitlement,
  getEffectiveEntitlementStatus,
} from '../../shared/domain/entitlement-state'
import {
  computeRelativeMskExpiryMs,
  formatDaysRu,
  formatMskDateYmd,
  formatValidityRu,
  mskDateEndInclusiveMs,
  mskDateStartMs,
} from '../../shared/domain/msk'

describe('MSK inclusive date helpers (INV-7.1 / INV-7.2)', () => {
  it('links only the in-range days of the first and last weeks of a report', () => {
    const window = {
      fromMs: mskDateStartMs('2026-12-02'),
      toMs: mskDateEndInclusiveMs('2027-01-15'),
      asOfMs: mskDateStartMs('2027-01-20'),
    }
    expect(operationDates(window, 'week', '2026-11-30')).toEqual({
      from: '2026-12-02',
      to: '2026-12-06',
    })
    expect(operationDates(window, 'week', '2027-01-11')).toEqual({
      from: '2027-01-11',
      to: '2027-01-15',
    })
    const current = { ...window, toMs: null }
    expect(operationDates(current, 'week', '2027-01-18')).toEqual({
      from: '2027-01-18',
      to: '2027-01-20',
    })
    expect(reportDates(current)).toEqual({ from: '2026-12-02', to: '2027-01-20' })
    expect(reportDates({ ...current, fromMs: null })).toEqual({ from: undefined, to: undefined })
  })

  it('resolves YYYY-MM-DD to 23:59:59.999+03:00', () => {
    const endMs = mskDateEndInclusiveMs('2026-12-14')
    expect(new Date(endMs).toISOString()).toBe('2026-12-14T20:59:59.999Z')
    expect(formatMskDateYmd(endMs)).toBe('2026-12-14')
    expect(formatMskDateYmd(endMs + 1)).toBe('2026-12-15')
  })

  it('caps RELATIVE_DAYS expiry at hard cutoff date', () => {
    const winMs = Date.parse('2026-12-10T10:00:00+03:00')
    const uncapped = computeRelativeMskExpiryMs(winMs, 10)
    expect(formatMskDateYmd(uncapped)).toBe('2026-12-20')

    const capped = computeRelativeMskExpiryMs(winMs, 10, '2026-12-15')
    expect(formatMskDateYmd(capped)).toBe('2026-12-15')
  })

  it('words certificate validity with Russian day plurals', () => {
    expect([1, 3, 5, 11, 14, 21, 22, 111].map(formatDaysRu)).toEqual([
      '1 день',
      '3 дня',
      '5 дней',
      '11 дней',
      '14 дней',
      '21 день',
      '22 дня',
      '111 дней',
    ])
    expect(
      formatValidityRu({
        validityMode: 'RELATIVE_DAYS',
        validityRelativeDays: 21,
        redemptionHardCutoffDate: '2027-04-30',
      })
    ).toBe('21 день, но не позднее 30 апреля 2027')
    expect(formatValidityRu({ validityMode: 'RELATIVE_DAYS', validityRelativeDays: 14 })).toBe(
      '14 дней с даты получения'
    )
    expect(formatValidityRu({ validityMode: 'FIXED_DATE', validityFixedDate: '2027-01-31' })).toBe(
      'до 31 января 2027 включительно'
    )
  })
})

describe('Campaign date range wording', () => {
  it('shortens a same-year range and names open ends', () => {
    expect(formatDateRangeCompact('02.12.2026', '28.12.2026')).toBe('02.12 – 28.12.2026')
    expect(formatDateRangeCompact('02.12.2026', '03.03.2027')).toBe('02.12.2026 – 03.03.2027')
    expect(formatDateRangeCompact('Не задан', 'Бессрочно')).toBe('Даты не заданы')
    expect(formatDateRangeCompact('Не задан', '03.03.2027')).toBe('до 03.03.2027')
    expect(formatDateRangeCompact('02.12.2026', 'Бессрочно')).toBe(
      'с 02.12.2026, без даты окончания'
    )
  })
})

describe('Entitlement state transitions (A8 / AT-11)', () => {
  it('computes EXPIRED deterministically at 23:59:59.999 MSK boundary', () => {
    const expiresAt = mskDateEndInclusiveMs('2026-12-14')
    expect(getEffectiveEntitlementStatus('ISSUED', expiresAt, expiresAt)).toBe('ISSUED')

    expect(getEffectiveEntitlementStatus('ISSUED', expiresAt, expiresAt + 1)).toBe('EXPIRED')
  })

  it('enforces EXTEND/VOID strictly on ISSUED and UNREDEEM strictly on REDEEMED', () => {
    expect(canExtendOrVoidEntitlement('ISSUED')).toBe(true)
    expect(canExtendOrVoidEntitlement('REDEEMED')).toBe(false)
    expect(canExtendOrVoidEntitlement('VOIDED')).toBe(false)

    expect(canUnredeemEntitlement('REDEEMED')).toBe(true)
    expect(canUnredeemEntitlement('ISSUED')).toBe(false)
    expect(canUnredeemEntitlement('VOIDED')).toBe(false)
  })
})

describe('Unambiguous prize code constants (INV-3.2 / A11)', () => {
  it('excludes ambiguous characters and requires >=8 random chars', () => {
    expect(UNAMBIGUOUS_CODE_ALPHABET.length).toBe(32)
    expect(UNAMBIGUOUS_CODE_ALPHABET).not.toMatch(/[0O1Il]/)
    expect(MIN_AUTO_CODE_RANDOM_LENGTH).toBeGreaterThanOrEqual(8)
  })
})
