import { describe, expect, it } from 'vitest'
import { extractLookupPhoneDigits } from '../../shared/domain/phone'
import { parseRedeemQuery } from '../../shared/domain/redeem-lookup'

describe('parseRedeemQuery', () => {
  it('reads a code dictated with spaces, in lower case or without the hyphen', () => {
    expect(parseRedeemQuery('REME 7ZJ72EST').code).toBe('REME-7ZJ72EST')
    expect(parseRedeemQuery(' reme-7zj72est ').code).toBe('REME-7ZJ72EST')
    expect(parseRedeemQuery('reme7zj72est').code).toBe('REME-7ZJ72EST')
    expect(parseRedeemQuery('7ZJ7 2EST').codeCore).toBe('7ZJ72EST')
  })

  it('refuses short or generic partial queries, so reception cannot list the base', () => {
    for (const q of ['E', 'R', '-', 'REME', 'REME-', 'REME-7Z', '12', '900']) {
      const parsed = parseRedeemQuery(q)
      expect(parsed.codeCore, q).toBe('')
      expect(parsed.phoneSuffix, q).toBe('')
    }
  })

  it('keeps local suffixes and the country code of explicit international numbers', () => {
    expect(parseRedeemQuery('REME-FG2345XZ').phoneSuffix).toBe('')
    expect(extractLookupPhoneDigits('код 2345')).toBe('')
    expect(parseRedeemQuery('4567').phoneSuffix).toBe('4567')
    expect(parseRedeemQuery('8 (900) 000-31-05').phoneSuffix).toBe('9000003105')
    expect(parseRedeemQuery('+7 900 000-31-05').phoneSuffix).toBe('9000003105')
    expect(extractLookupPhoneDigits('8 (900) 000-31-05')).toBe('79000003105')
    expect(extractLookupPhoneDigits(' +852 6123 4567')).toBe('85261234567')
    expect(parseRedeemQuery('+852 6123 4567').phoneSuffix).toBe('85261234567')
  })
})
