import type { H3Event } from 'h3'

/** Phones open the file in the calendar straight from the link, without a download in between. */
export function sendCalendar(event: H3Event, file: string) {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  setResponseHeader(event, 'Content-Type', 'text/calendar; charset=utf-8')
  setResponseHeader(event, 'Content-Disposition', 'inline; filename="reme-clinic.ics"')
  return file
}
