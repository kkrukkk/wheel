import { DAY_MS, formatMskDateYmd, formatMskDateYmdLongRu, mskDateStartMs } from './msk'
import type { InviteEvent } from '../schemas/campaign'

const REMIND_DAYS_BEFORE = 3

/** The day to remind about a certificate, or null when it is today or already behind. */
export function reminderDate(expiresAtMs: number, now: number): string | null {
  const day = formatMskDateYmd(expiresAtMs - REMIND_DAYS_BEFORE * DAY_MS)
  return day > formatMskDateYmd(now) ? day : null
}

/** RFC 5545: commas, semicolons and line breaks are escaped, lines fold at 75 bytes. */
function line(name: string, text: string) {
  const escaped = text.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n')
  const encoder = new TextEncoder()
  let bytes = 0
  let folded = ''
  for (const letter of name + ':' + escaped) {
    const size = encoder.encode(letter).length
    if (bytes + size > 73) {
      folded += '\r\n '
      bytes = 0
    }
    folded += letter
    bytes += size
  }
  return folded
}

const compact = (ymd: string) => ymd.replaceAll('-', '')
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '')

function calendar(uid: string, now: number, details: string[], alarm: [string, string]) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//ReMe Clinic//Certificates//RU',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}@reme-clinic.ru`,
    `DTSTAMP:${stamp(now)}`,
    ...details,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `TRIGGER:${alarm[0]}`,
    line('DESCRIPTION', alarm[1]),
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}

/** The event itself, with a reminder three hours before. Two hours are held in the calendar. */
export function eventInvitation(params: {
  slug: string
  revision: number
  event: InviteEvent
  title: string
  now: number
  pageUrl: string
  phone: string
}): string {
  const [hours, minutes] = params.event.time.split(':').map(Number)
  const start = mskDateStartMs(params.event.date) + (hours! * 60 + minutes!) * 60_000
  return calendar(
    `${params.slug}-${params.revision}`,
    params.now,
    [
      `DTSTART:${stamp(start)}`,
      'DURATION:PT2H',
      line('SUMMARY', params.title),
      line('LOCATION', params.event.place),
      line('DESCRIPTION', `Приглашение: ${params.pageUrl}. Телефон клиники: ${params.phone}`),
    ],
    ['-PT3H', params.title]
  )
}

/** A calendar file for the guest's own phone: the clinic, the date and the page, no code and no name. */
export function certificateReminder(params: {
  slug: string
  expiresAtMs: number
  now: number
  pageUrl: string
  phone: string
}): string | null {
  const day = reminderDate(params.expiresAtMs, params.now)
  if (!day) return null
  const until = formatMskDateYmdLongRu(formatMskDateYmd(params.expiresAtMs))
  return calendar(
    `${params.slug}-${compact(day)}`,
    params.now,
    [
      `DTSTART;VALUE=DATE:${compact(day)}`,
      `DTEND;VALUE=DATE:${compact(formatMskDateYmd(mskDateStartMs(day) + DAY_MS))}`,
      line('SUMMARY', `Подарок Re’Me Clinic действует до ${until}`),
      line('DESCRIPTION', `Запишитесь по телефону ${params.phone}. Сертификат: ${params.pageUrl}`),
      'TRANSP:TRANSPARENT',
    ],
    ['PT11H', 'Подарок Re’Me Clinic']
  )
}
