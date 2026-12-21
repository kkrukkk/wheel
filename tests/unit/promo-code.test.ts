import { expect, it, vi } from 'vitest'
import { randomInt } from 'node:crypto'
import { generateUnambiguousCode } from '../../server/utils/crypto'
import { UNAMBIGUOUS_CODE_ALPHABET } from '../../shared/constants/domain'

vi.mock('node:crypto', async (original) => ({
  ...(await original<typeof import('node:crypto')>()),
  randomInt: vi.fn(),
}))

it('redraws a suffix completing a reserved TEST prefix', () => {
  vi.mocked(randomInt)
    .mockReturnValueOnce(UNAMBIGUOUS_CODE_ALPHABET.indexOf('T'))
    .mockReturnValue(0)
  expect(generateUnambiguousCode('TES')).toBe('TES' + UNAMBIGUOUS_CODE_ALPHABET[0]!.repeat(8))
  expect(() => generateUnambiguousCode('TEST')).toThrow()
})
