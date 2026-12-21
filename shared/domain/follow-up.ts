import type { FollowUpStatus } from '../constants/domain'

/** One name per stage of work with a lead, in the list, its filter and the lead card. */
export const FOLLOW_UP_STATUS_LABELS: Record<FollowUpStatus, string> = {
  NEW: 'Новая',
  CONTACTED: 'Связались',
  BOOKED: 'Записан на приём',
  WON: 'Визит состоялся',
  LOST: 'Отказ',
}

const NOTE_LIMIT = 1000

/**
 * Puts one dated line on top of the clinic's note, newest first, so the history of calls stays in
 * the existing note field. Past the 1000 limit the oldest characters give way, never the whole note.
 */
export function appendFollowUpNote(
  previous: string | null,
  line: string,
  limit: number = NOTE_LIMIT
): string {
  const note = previous ? `${line}\n${previous}` : line
  return note.length > limit ? note.slice(0, limit).trimEnd() : note
}
