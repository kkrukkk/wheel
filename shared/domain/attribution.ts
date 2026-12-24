/** Only campaign tags and known ad click IDs may follow a visitor into the draw. */
export const attributionKeys = {
  utmSource: 'utm_source',
  utmMedium: 'utm_medium',
  utmCampaign: 'utm_campaign',
  utmContent: 'utm_content',
  utmTerm: 'utm_term',
  yclid: 'yclid',
  rbClickid: 'rb_clickid',
  ymUid: '_ym_uid',
  gclid: 'gclid',
  fbclid: 'fbclid',
} as const

type Key = keyof typeof attributionKeys
type Tags = Partial<Record<Key, string>>
const keys = Object.keys(attributionKeys) as Key[]

// Exclude contact details, nested URLs and control characters. Preserve the case of opaque IDs.
export const campaignTag = /^(?!.*(?:\d[ .-]*){10})[\p{L}\p{N}][\p{L}\p{N} _.~-]*$/u
export const clickId = /^(?!(?:[78]?9\d{9})$)[A-Za-z0-9_.~-]+$/

export function cleanAttribution(input?: Tags): Tags {
  const tags: Tags = {}
  for (const key of keys) {
    const value = input?.[key]
    if (typeof value !== 'string') continue
    const tag = value.trim()
    if (key.startsWith('utm')) {
      if (campaignTag.test(tag)) tags[key] = tag.toLowerCase().slice(0, 120)
    } else if (tag.length <= 120 && clickId.test(tag)) tags[key] = tag
  }
  return tags
}

export function parseAttribution(search: string) {
  const params = new URLSearchParams(search)
  const raw = Object.fromEntries(keys.map((key) => [key, params.get(attributionKeys[key])]))
  return cleanAttribution(raw)
}

/** The address one guest sends to another: the source is its only tag, and it names nobody. */
export function friendPath(slug: string) {
  return campaignPath(slug, { utmSource: 'friend' })
}

export function campaignPath(slug: string, tags: Tags) {
  const params = new URLSearchParams()
  for (const key of keys) {
    const value = tags[key]
    if (value) params.set(attributionKeys[key], value)
  }
  return '/c/' + encodeURIComponent(slug) + (params.size ? '?' + params : '')
}
