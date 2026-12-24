/** Placements the share dialog builds tagged links for. */
export const CAMPAIGN_PLACEMENTS = {
  tilda_banner: 'Сайт клиники',
  telegram: 'Telegram',
  qr_clinic: 'QR на стойке',
} as const

/** Common hand-made `utm_source` values, so staff never read a raw slug in the workspace. */
const KNOWN_SOURCES: Record<string, string> = {
  ...CAMPAIGN_PLACEMENTS,
  tilda_site: 'Сайт клиники',
  tilda_inline: 'Встроенная акция',
  yandex: 'Яндекс',
  yandex_direct: 'Яндекс Директ',
  vk: 'ВКонтакте',
  vk_post: 'Пост ВКонтакте',
  vk_ads: 'VK Реклама',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  max: 'MAX',
  email: 'Рассылка',
  sms: 'SMS',
  friend: 'Подруга',
}

export const ANALYTICS_SOURCES = [...Object.keys(KNOWN_SOURCES), 'direct']

/** One label for a lead's source in the list, the lead card and analytics. Exports keep raw values. */
export function placementName(source: string) {
  const key = source.trim().toLowerCase()
  if (key === 'direct') return 'Без метки'
  return Object.hasOwn(KNOWN_SOURCES, key) ? KNOWN_SOURCES[key]! : source
}

export const LINK_CHANNELS = ['vk', 'max', 'telegram', 'whatsapp', 'qr_clinic'].map((value) => ({
  value,
  label: placementName(value),
}))

const KNOWN_MEDIUMS: Record<string, string> = {
  offline: 'Офлайн',
  social: 'Соцсети',
  cpc: 'Контекстная реклама',
  email: 'Рассылка',
  messenger: 'Мессенджер',
  website: 'Сайт',
  popup: 'Всплывающее окно',
  inline_block: 'Блок на странице',
  banner: 'Баннер',
  qr: 'QR-код',
  referral: 'Переход по ссылке',
}

/** `utm_medium` in words for staff; an empty or unknown value stays as it is. */
export function mediumName(medium: string) {
  const key = medium.trim().toLowerCase()
  return Object.hasOwn(KNOWN_MEDIUMS, key) ? KNOWN_MEDIUMS[key]! : medium
}
