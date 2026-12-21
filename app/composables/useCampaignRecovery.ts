import type { PublicScreenState } from '~~/shared/constants/presets'
import type { EntitlementViewDTO, PublicCampaignDTO } from '~~/shared/schemas/public'
import type { SpinSubmitResult } from './useCampaignDraw'

/** Keep certificate recovery and campaign deadlines separate from the wheel animation.
 * A late response from an earlier visit must not replace a newly submitted spin. */
export function useCampaignRecovery(
  slug: string,
  publicDto: Ref<PublicCampaignDTO | undefined>,
  refresh: () => Promise<void>,
  cookiesBlocked: Readonly<Ref<boolean>>
) {
  const countdownNow = ref<number | null>(null)
  const safeHintSlug = slug.replace(/[^a-z0-9_-]/gi, '').slice(0, 48)
  const hasRecoveryHint = useState<boolean>(`public-recovery-hint-${slug}`, () =>
    Boolean(
      import.meta.server &&
      useCookie<string | null>(`reme_rec_hint_${safeHintSlug}`, { decode: (v) => v ?? null })
        .value === '1'
    )
  )
  const screenState = ref<PublicScreenState>(
    hasRecoveryHint.value ? 'loading' : (publicDto.value?.publicState ?? 'loading')
  )
  const recoveredEntitlement = ref<EntitlementViewDTO | null>(null)

  watch(
    () => publicDto.value?.publicState,
    (next) => {
      if (
        next &&
        !hasRecoveryHint.value &&
        !recoveredEntitlement.value &&
        screenState.value !== 'already-participated'
      ) {
        screenState.value = next
      }
    }
  )

  let recoveryController: AbortController | undefined
  const recoveryFailed = ref(false)
  const recoveryNotice = ref<'expired' | 'revoked' | 'unavailable' | null>(null)
  let campaignController: AbortController | undefined
  const checkingRecovery = ref(false)
  let spinInFlight = false
  let spinSettled = false
  let deferredRecoveredEntitlement: EntitlementViewDTO | null = null

  let chatRetry: number | undefined
  let pendingRecovery: Promise<boolean> | undefined
  function requestRecovery(chatChecks = 0) {
    if (pendingRecovery && !recoveryController?.signal.aborted) return pendingRecovery
    window.clearTimeout(chatRetry)
    const pending = checkRecovery(chatChecks).finally(() => {
      if (pendingRecovery === pending) pendingRecovery = undefined
    })
    pendingRecovery = pending
    return pending
  }

  async function checkRecovery(chatChecks: number) {
    const controller = new AbortController()
    recoveryController = controller
    checkingRecovery.value = true
    const timeout = window.setTimeout(() => controller.abort('timeout'), 15_000)
    const retryAfter = await recoverCertificate(slug, controller.signal).finally(() =>
      window.clearTimeout(timeout)
    )
    if (controller.signal.aborted && controller.signal.reason !== 'timeout') return false
    checkingRecovery.value = false
    if (retryAfter === 'failed') return false
    // Only a pending chat link warrants retries. Wait for each reply, then back off.
    if (chatChecks < 2 && retryAfter && retryAfter > 0) {
      chatRetry = window.setTimeout(
        () => {
          if (!document.hidden && screenState.value === 'wheel' && !spinInFlight)
            void requestRecovery(chatChecks + 1)
        },
        retryAfter * 1000 * (chatChecks + 1)
      )
    }
    return true
  }

  function leaveRecovery() {
    if (checkingRecovery.value || recoveredEntitlement.value) return
    hasRecoveryHint.value = false
    recoveryFailed.value = false
    screenState.value = publicDto.value?.publicState ?? 'loading'
    if (!publicDto.value) void refresh()
  }

  async function recheckCampaign() {
    campaignController?.abort()
    const controller = new AbortController()
    campaignController = controller
    try {
      const latest = await $fetch<PublicCampaignDTO>(`/api/public/campaigns/${slug}`, {
        signal: controller.signal,
      })
      if (!controller.signal.aborted) publicDto.value = latest
    } catch {
      // A background refresh must preserve the displayed form or an ongoing issuance.
    }
  }

  function syncVisibleState() {
    if (document.hidden || spinInFlight) return
    // With cookies blocked, the issue response is the only copy in this tab.
    // A recovery attempt would always return 204, even just after issuance.
    if (cookiesBlocked.value && spinSettled && !endedLocally()) return
    // A second tab may have claimed by phone while this one was hidden.
    const onWheel = screenState.value === 'wheel'
    const recover = screenState.value === 'result' || hasRecoveryHint.value || recoveryFailed.value
    if (recover || (onWheel && !cookiesBlocked.value)) void requestRecovery()
    if (!spinSettled && (onWheel || !recover)) void recheckCampaign()
  }

  // Not throttled: a click inside a Tilda frame also focuses it, just before the guest leaves for
  // the chat, and a throttle would then swallow the real return.
  function syncOnFocus() {
    if (
      screenState.value === 'wheel' &&
      publicDto.value &&
      publicDto.value.appearance.giftMethod !== 'phone'
    )
      syncVisibleState()
  }

  function onPageShow(event: PageTransitionEvent) {
    if (event.persisted) syncVisibleState()
  }

  onMounted(() => {
    window.addEventListener('pageshow', onPageShow)
    document.addEventListener('visibilitychange', syncVisibleState)
    // A desktop messenger can take focus without hiding this tab.
    window.addEventListener('focus', syncOnFocus)
    watch(
      () => {
        if (screenState.value === 'result') {
          const certificate = recoveredEntitlement.value
          return certificate?.status === 'ISSUED' ? certificate.expiresAtMs : null
        }
        if (screenState.value === 'prestart') return publicDto.value?.startsAtMs
        return screenState.value === 'wheel' ? publicDto.value?.endsAtMs : null
      },
      (deadline, _, onCleanup) => {
        if (!deadline) return
        let timer: number
        const schedule = () => {
          const remaining = deadline + 1 - Date.now()
          if (remaining <= 0) {
            syncVisibleState()
            // Recheck if a device clock is ahead of the server or the network was unavailable.
            timer = window.setTimeout(schedule, 60_000)
          } else timer = window.setTimeout(schedule, Math.min(remaining, 2_147_483_647))
        }
        schedule()
        onCleanup(() => window.clearTimeout(timer))
      },
      { immediate: true }
    )
    watch(
      () =>
        screenState.value === 'wheel' &&
        publicDto.value?.showCountdown &&
        publicDto.value?.endsAtMs,
      (endsAtMs, _, onCleanup) => {
        if (!endsAtMs) return
        const updateCountdown = () => {
          countdownNow.value = Date.now()
        }
        updateCountdown()
        const timer = window.setInterval(updateCountdown, 15_000)
        onCleanup(() => window.clearInterval(timer))
      },
      { immediate: true }
    )
  })
  function applyRecoveredEntitlement(entitlement: EntitlementViewDTO) {
    recoveryFailed.value = false
    recoveredEntitlement.value = entitlement
    screenState.value = 'result'
    hasRecoveryHint.value = false
  }

  function endedLocally() {
    const deadline = recoveredEntitlement.value?.expiresAtMs
    return deadline !== undefined && Date.now() > deadline
  }

  async function recoverCertificate(campaignSlug: string, signal: AbortSignal) {
    try {
      // 204 (no cookie in this browser) resolves to an empty body.
      const response = await $fetch.raw<{ entitlement: EntitlementViewDTO } | null>(
        `/api/public/campaigns/${campaignSlug}/recovery`,
        {
          method: 'POST',
          signal,
        }
      )
      if (signal.aborted || (spinSettled && screenState.value !== 'result')) return
      recoveryFailed.value = false
      const rec = response._data
      if (response.status === 204 && screenState.value === 'wheel' && !hasRecoveryHint.value)
        return Number(response.headers.get('Retry-After'))
      if (rec?.entitlement) {
        recoveryNotice.value = null
        if (spinInFlight) {
          deferredRecoveredEntitlement = rec.entitlement
        } else {
          applyRecoveredEntitlement(rec.entitlement)
        }
        return
      }
      if (!spinInFlight && (hasRecoveryHint.value || recoveredEntitlement.value)) {
        recoveryNotice.value = endedLocally() ? 'expired' : 'unavailable'
      }
    } catch (error) {
      if (
        (signal.aborted && signal.reason !== 'timeout') ||
        (spinSettled && screenState.value !== 'result')
      )
        return
      const status = (error as { statusCode?: number }).statusCode
      if (status !== 404 && status !== 410) {
        if (hasRecoveryHint.value || recoveredEntitlement.value) recoveryFailed.value = true
        return 'failed' as const
      }
      if (!spinInFlight && (hasRecoveryHint.value || recoveredEntitlement.value)) {
        recoveryNotice.value =
          status === 410 ? 'revoked' : endedLocally() ? 'expired' : 'unavailable'
      }
    }
    if (spinInFlight || signal.aborted) return
    recoveryFailed.value = false
    hasRecoveryHint.value = false
    if (screenState.value === 'loading' || screenState.value === 'result') {
      recoveredEntitlement.value = null
      spinSettled = false
      screenState.value = publicDto.value?.publicState ?? 'loading'
      await refresh()
    }
  }

  onBeforeUnmount(() => {
    window.clearTimeout(chatRetry)
    document.removeEventListener('visibilitychange', syncVisibleState)
    window.removeEventListener('pageshow', onPageShow)
    window.removeEventListener('focus', syncOnFocus)
    campaignController?.abort()
    recoveryController?.abort()
  })

  function beginSubmission() {
    campaignController?.abort()
    spinInFlight = true
  }

  async function finishSubmission(result: SpinSubmitResult) {
    spinInFlight = false
    if (result.ok) {
      spinSettled = true
      deferredRecoveredEntitlement = null
      recoveryController?.abort()
      checkingRecovery.value = false
      return
    }
    if (
      deferredRecoveredEntitlement &&
      (!result.nextState || result.code === 'ALREADY_PARTICIPATED')
    ) {
      applyRecoveredEntitlement(deferredRecoveredEntitlement)
    }
    deferredRecoveredEntitlement = null
    if (result.nextState && result.nextState !== 'already-participated') {
      recoveryController?.abort()
      checkingRecovery.value = false
      await refresh()
    }
  }
  return {
    screenState,
    recoveredEntitlement,
    hasRecoveryHint,
    recoveryFailed,
    recoveryNotice,
    checkingRecovery,
    countdownNow,
    requestRecovery,
    leaveRecovery,
    recheckCampaign,
    beginSubmission,
    finishSubmission,
    applyRecoveredEntitlement,
  }
}
