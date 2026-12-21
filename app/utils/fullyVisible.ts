/** Whether `el` is wholly inside the top-level viewport; inside a frame only an observer can tell. */
export function fullyVisible(el: HTMLElement) {
  return new Promise<boolean>((resolve) => {
    const observer = new IntersectionObserver(([entry]) => {
      observer.disconnect()
      resolve((entry?.intersectionRatio ?? 0) > 0.98)
    })
    observer.observe(el)
  })
}

/** The host alone knows its visual viewport. Send dimensions only to the embedding origin. */
export function tellEmbeddingPage(
  data:
    | { type: 'reme-wheel:resize'; height: number }
    | { type: 'reme-wheel:reveal'; top: number; height: number }
) {
  if (window.self === window.top || !document.referrer) return
  try {
    const origin = new URL(document.referrer).origin
    if (origin !== 'null') window.parent.postMessage(data, origin)
  } catch {
    // A WebView can supply a non-URL referrer. Never fall back to a wildcard.
  }
}

export function revealInFrame(region: HTMLElement) {
  if (!region.isConnected || window.self === window.top) return
  const rect = region.getBoundingClientRect()
  tellEmbeddingPage({
    type: 'reme-wheel:reveal',
    top: Math.max(0, Math.round(rect.top + window.scrollY)),
    height: Math.ceil(rect.height),
  })
}
