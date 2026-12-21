import { tellEmbeddingPage } from '~/utils/fullyVisible'

function cookiesAvailable() {
  if (!navigator.cookieEnabled) return false
  // WebViews can report cookies enabled while silently rejecting writes.
  try {
    document.cookie = 'reme_probe=1; Max-Age=5; SameSite=Lax'
    const available = document.cookie.split(';').some((c) => c.trim() === 'reme_probe=1')
    document.cookie = 'reme_probe=; Max-Age=0; SameSite=Lax'
    return available
  } catch {
    return false
  }
}

export function useCampaignFrame(
  embedded: Ref<boolean>,
  content: Readonly<Ref<HTMLElement | null>>
) {
  const cookiesReady = ref(false)
  const cookiesBlocked = ref(false)
  const storageBlocked = ref(false)
  onMounted(() => {
    cookiesBlocked.value = !cookiesAvailable()
    cookiesReady.value = true
    try {
      sessionStorage.setItem('reme_probe', '1')
      storageBlocked.value = sessionStorage.getItem('reme_probe') !== '1'
      sessionStorage.removeItem('reme_probe')
    } catch {
      storageBlocked.value = true
    }
    watch(
      [embedded, content],
      ([enabled, root], _, cleanup) => {
        if (!enabled || !root || window.parent === window) return
        const observer = new ResizeObserver(([entry]) => {
          if (entry)
            tellEmbeddingPage({ type: 'reme-wheel:resize', height: entry.contentRect.height })
        })
        observer.observe(root)
        cleanup(() => observer.disconnect())
      },
      { immediate: true }
    )
  })
  return { cookiesReady, cookiesBlocked, storageBlocked }
}
