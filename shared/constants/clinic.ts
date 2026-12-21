/** Synthetic defaults for local development. Production requires explicit contacts. */
export const DEMO_CLINIC_PHONE = '+7 900 000 00 00'
export const DEMO_SQNS_URL = 'https://sqns.ru/'

export function clinicPhone(display: string) {
  return { display, href: 'tel:' + display.replaceAll(' ', '') }
}
