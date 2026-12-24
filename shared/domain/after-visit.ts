/** Where a guest may leave a review. The address of each belongs to its own site and to nothing else. */
export const REVIEW_PLATFORMS = [
  {
    key: 'yandex',
    label: 'Яндекс Карты',
    host: /^(?:[a-z0-9-]+\.)*yandex\.(?:ru|com|by|kz)$/,
    example: 'https://yandex.ru/maps/org/…',
  },
  {
    key: 'twoGis',
    label: '2ГИС',
    host: /^(?:[a-z0-9-]+\.)*2gis\.(?:ru|com)$/,
    example: 'https://2gis.ru/…',
  },
  {
    key: 'prodoctorov',
    label: 'ПроДокторов',
    host: /^(?:[a-z0-9-]+\.)*prodoctorov\.ru$/,
    example: 'https://prodoctorov.ru/…',
  },
] as const

type ReviewPlatform = (typeof REVIEW_PLATFORMS)[number]
export type ReviewPlatformKey = ReviewPlatform['key']
export type ReviewLinks = Partial<Record<ReviewPlatformKey, string>>

export function isReviewUrl(raw: string, host: RegExp): boolean {
  if (raw.length > 300 || /\s/.test(raw)) return false
  try {
    const { protocol, username, password, port, hostname } = new URL(raw)
    return protocol === 'https:' && !username && !password && !port && host.test(hostname)
  } catch {
    return false
  }
}

/** The saved links, checked again: a value that is not an address of its platform is never shown. */
export function reviewLinks(
  saved: unknown
): { key: ReviewPlatformKey; label: string; url: string }[] {
  const links = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>
  return REVIEW_PLATFORMS.flatMap(({ key, label, host }) => {
    const url = Object.hasOwn(links, key) ? links[key] : undefined
    return typeof url === 'string' && isReviewUrl(url, host) ? [{ key, label, url }] : []
  })
}

/** The page a guest opens after the visit. It knows the campaign and nothing about the guest. */
export function afterVisitPath(slug: string) {
  return '/spasibo?c=' + encodeURIComponent(slug)
}
