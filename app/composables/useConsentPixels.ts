/**
 * Strictly consent-gated Yandex.Metrica & VK Ads pixel loader (DEC-07).
 * Zero requests to mc.yandex.ru or top-fwz1.mail.ru ever fire before explicit user consent.
 */

import type { PublicEvent } from '~~/shared/schemas/public'

const CONSENT_COOKIE_NAME = 'reme_analytics_consent'

declare global {
  interface Window {
    ym?: (...args: unknown[]) => void
    _tmr?: Array<Record<string, unknown>>
  }
}

function readConsentCookie(): 'granted' | 'denied' | null {
  if (typeof document === 'undefined') return null
  let cookies: string[]
  try {
    cookies = document.cookie.split(';')
  } catch {
    return null
  }
  for (const part of cookies) {
    const [k, v] = part.trim().split('=')
    if (k === CONSENT_COOKIE_NAME) {
      if (v === 'granted') return 'granted'
      if (v === 'denied') return 'denied'
    }
  }
  return null
}

let metricaLoadedId = ''
let vkLoadedId = ''

export function useConsentPixels(config: {
  yandexMetricaId: MaybeRefOrGetter<string>
  vkPixelId: MaybeRefOrGetter<string>
}) {
  const consentState = ref<'unknown' | 'granted' | 'denied'>('unknown')

  function injectPixelsIfGranted() {
    if (typeof window === 'undefined' || consentState.value !== 'granted') return

    const ymId = toValue(config.yandexMetricaId).trim()
    if (ymId && /^\d+$/.test(ymId) && metricaLoadedId !== ymId) {
      metricaLoadedId = ymId
      const numericId = Number(ymId)
      const w = window as unknown as Record<string, unknown>
      if (!w.ym) {
        const stub = (...args: unknown[]) => {
          ;(stub as unknown as { a: unknown[][] }).a.push(args)
        }
        ;(stub as unknown as { a: unknown[][]; l: number }).a = []
        ;(stub as unknown as { l: number }).l = Date.now()
        w.ym = stub
      }
      const script = document.createElement('script')
      script.async = true
      script.src = 'https://mc.yandex.ru/metrika/tag.js'
      document.head.appendChild(script)
      window.ym?.(numericId, 'init', {
        clickmap: true,
        // Messenger links carry a one-time start credential. Send named goals only.
        trackLinks: false,
        accurateTrackBounce: true,
      })
    }

    const vkId = toValue(config.vkPixelId).trim()
    if (vkId && /^\d+$/.test(vkId) && vkLoadedId !== vkId) {
      vkLoadedId = vkId
      window._tmr = window._tmr || []
      window._tmr.push({
        id: vkId,
        type: 'pageView',
        start: Date.now(),
      })
      const script = document.createElement('script')
      script.async = true
      script.src = 'https://top-fwz1.mail.ru/js/code.js'
      document.head.appendChild(script)
    }
  }

  function hydrateConsent() {
    const stored = readConsentCookie()
    if (stored === 'granted') {
      consentState.value = 'granted'
      try {
        injectPixelsIfGranted()
      } catch {
        // A blocked counter must never interrupt participation or recovery.
      }
    } else if (stored === 'denied') {
      consentState.value = 'denied'
    } else {
      consentState.value = 'unknown'
    }
  }

  function sendGoal(goalName: PublicEvent | 'wheel_lead_submit') {
    if (
      typeof window === 'undefined' ||
      consentState.value !== 'granted' ||
      readConsentCookie() !== 'granted'
    )
      return
    const ymId = toValue(config.yandexMetricaId).trim()
    if (ymId && /^\d+$/.test(ymId)) {
      window.ym?.(Number(ymId), 'reachGoal', goalName)
    }
    const vkId = toValue(config.vkPixelId).trim()
    if (vkId && /^\d+$/.test(vkId)) {
      window._tmr = window._tmr || []
      window._tmr.push({ type: 'reachGoal', id: vkId, goal: goalName })
    }
  }

  return {
    hydrateConsent,
    trackGoal(goal: Parameters<typeof sendGoal>[0]) {
      try {
        sendGoal(goal)
      } catch {
        // The first-party event was submitted separately.
      }
    },
  }
}
