import { describe, expect, it } from 'vitest'
import { appendFollowUpNote } from '../../shared/domain/follow-up'

describe('lead notes', () => {
  it('puts the newest line on top and trims only the oldest characters past the limit', () => {
    expect(appendFollowUpNote(null, 'a')).toBe('a')
    expect(appendFollowUpNote('b\nc', 'a')).toBe('a\nb\nc')
    // A long marketer note loses its tail, never the whole text
    const long = 'x'.repeat(980)
    const next = appendFollowUpNote(long, '11.12 · Не дозвонились')
    expect(next.length).toBeLessThanOrEqual(1000)
    expect(next.startsWith('11.12 · Не дозвонились\nxxx')).toBe(true)
  })
})
