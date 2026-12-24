/** Synthetic defaults for local development. Production requires explicit contacts. */
export const DEMO_CLINIC_PHONE = '+7 900 000 00 00'
export const DEMO_SQNS_URL = 'https://sqns.ru/'
/** Where the clinic receives guests: the first suggestion for the place of an event. */
export const CLINIC_PLACE = 'Re’Me Clinic, пр-д Берёзовой Рощи, 10'

export function clinicPhone(display: string) {
  return { display, href: 'tel:' + display.replaceAll(' ', '') }
}
