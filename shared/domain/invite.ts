import {
  formatMskDateYmdLongRu,
  mskDateStartMs,
  MSK_OFFSET_MS,
  type CertificateValidity,
} from './msk'
import { mechanicCopy } from './mechanic'
import type { InviteEvent } from '../schemas/campaign'

/** Only an invitation has a date and a place. Another mechanic keeps a saved event and ignores it. */
export function inviteEvent(appearance: { mechanic?: string; event?: InviteEvent | null }) {
  return appearance.mechanic === 'invite' ? (appearance.event ?? null) : null
}

/** An invitation to an event lives until the end of that day, whatever the other terms say. */
export function effectiveValidity(
  validity: CertificateValidity,
  event: InviteEvent | null
): CertificateValidity {
  return event ? { validityMode: 'FIXED_DATE', validityFixedDate: event.date } : validity
}

const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']

/** «29 декабря, вторник, 19:00». The editor also asks while the date is still empty. */
export function eventDayLabel({ date, time }: Pick<InviteEvent, 'date' | 'time'>) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Дата и время'
  const weekday = WEEKDAYS[new Date(mskDateStartMs(date) + MSK_OFFSET_MS).getUTCDay()]
  return [formatMskDateYmdLongRu(date).replace(/ \d{4}$/, ''), weekday, time]
    .filter(Boolean)
    .join(', ')
}

/** Stock words that name a gift or an invitation. A marketer's own text is never touched. */
const EVENT_COPY = {
  ctaLabel: [mechanicCopy.invite.ctaLabel, 'Получить приглашение'],
  resultHeadline: ['Подарочный сертификат', 'Приглашение'],
  phone: ['Телефон для сертификата', 'Телефон для приглашения'],
} as const

type EventDraft = {
  appearance: { mechanic?: string; event?: InviteEvent | null; ctaLabel: string }
  result: { resultHeadline: string }
  form: { fields: { label: string }[] }
}
export function matchEventCopy(draft: EventDraft, event = inviteEvent(draft.appearance)) {
  const on = event ? 1 : 0
  const say = (text: string, words: readonly [string, string]) =>
    text === words[1 - on] ? words[on]! : text
  draft.appearance.ctaLabel = say(draft.appearance.ctaLabel, EVENT_COPY.ctaLabel)
  draft.result.resultHeadline = say(draft.result.resultHeadline, EVENT_COPY.resultHeadline)
  for (const field of draft.form.fields) field.label = say(field.label, EVENT_COPY.phone)
}
