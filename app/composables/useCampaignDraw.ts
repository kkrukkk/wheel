import type { CampaignViewModel, PublicScreenState } from '~~/shared/constants/presets'
import type { EntitlementViewDTO, HeldPrize, PrizeSelection } from '~~/shared/schemas/public'
import type { previewDraw } from '~/utils/campaignPreview'
import type CampaignContactForm from '~/components/campaign/CampaignContactForm.vue'
import type WheelStage from '~/components/wheel/WheelStage.vue'
import type GiftReveal from '~/components/campaign/GiftReveal.vue'
import { revealInFrame } from '~/utils/fullyVisible'
import { isCompactCampaignWidth } from '~/utils/campaignLayout'
import { participationFailure } from './useParticipation'
import { revealLabels } from '~~/shared/domain/mechanic'
export interface SpinSubmitPayload {
  selection?: PrizeSelection
  phone: string
  name: string
  messenger: string
  email: string
  visitType: string
  pdnConsent: true
  companyWebsite: string
}

export type SpinSubmitResult =
  | {
      ok: true
      winningSectorId: string
      landingOffsetRatio: number
      entitlement: EntitlementViewDTO
      replayed: boolean
    }
  | {
      ok: false
      code: string
      message: string
      nextState?: PublicScreenState
    }

interface DrawOptions {
  campaign: CampaignViewModel
  mode: 'standalone' | 'preview'
  embedded: boolean
  screenState: PublicScreenState
  attempt?: (
    action: 'draw' | 'restore' | 'respin',
    phone?: string,
    companyWebsite?: string,
    answers?: string[]
  ) => Promise<HeldPrize | null>
  onSubmitSpin?: (payload: SpinSubmitPayload) => Promise<SpinSubmitResult>
  checkResult?: () => Promise<boolean>

  previewDraw?: typeof previewDraw
}
type DrawEvents = {
  metric: [event: 'wheel_landed']
  spinStart: []
  spinComplete: [
    payload: {
      sectorId: string
      entitlement?: EntitlementViewDTO
    },
  ]
  stateChange: [nextState: PublicScreenState]

  offerChanged: []
}
export function useCampaignDraw(
  props: Readonly<DrawOptions>,
  contactOpen: Ref<boolean>,
  emit: <K extends keyof DrawEvents>(event: K, ...args: DrawEvents[K]) => void
) {
  const visibleSectors = computed(() => props.campaign.sectors)
  const rootRef = ref<HTMLElement | null>(null)
  // Only a result the visitor asked for (form submit and spin) moves focus to the heading.
  // A certificate recovered on load leaves focus at the document start.
  const spinRequested = ref(false)
  const wheelRegion = ref<HTMLElement | null>(null)
  const contactForm = ref<InstanceType<typeof CampaignContactForm> | null>(null)

  /** The gift is known from the start: there is nothing to draw, to hold or to animate. */
  const invite = computed(() => props.campaign.mechanic === 'invite')
  /** The answers choose the gift. They live on this page only, until it is reserved. */
  const quiz = computed(() => props.campaign.mechanic === 'quiz')
  const answers = ref<string[]>([])
  const wheelFirst = computed(() => props.campaign.pageLayout === 'spin_first')
  const held = shallowRef<HeldPrize | null>(null)
  const choiceOpen = ref(false)
  const selectedId = ref<string>()
  const choices = computed(() => {
    const prize = held.value
    if (!prize?.firstPrize) return []
    return [prize.firstPrize, prize].flatMap((p) =>
      visibleSectors.value.filter((s) => s.id === p.winningSectorId)
    )
  })
  const selection = computed(() => {
    const prize = held.value
    if (!prize?.firstPrize) return prize
    if (selectedId.value === prize.firstPrize.winningSectorId)
      return { ...prize, ...prize.firstPrize }
    return selectedId.value === prize.winningSectorId ? prize : null
  })
  const heldIndex = computed(() =>
    visibleSectors.value.findIndex((s) => s.id === held.value?.winningSectorId)
  )
  const heldSector = computed(() =>
    visibleSectors.value.find((s) => s.id === selection.value?.winningSectorId)
  )
  let captured: SpinSubmitPayload | undefined
  /**
   * The draw began from the contact form (a spin_first page on a wide screen, or any page that
   * asked for the phone first): a gift without a choice is claimed at once, with no second press.
   */
  const fromForm = ref(false)
  let expiry: number | undefined
  const needsHold = computed(() => wheelFirst.value || props.campaign.allowRespin)
  const wheelStageRef = ref<InstanceType<typeof WheelStage> | null>(null)
  const giftStageRef = ref<InstanceType<typeof GiftReveal> | null>(null)

  // AUTO_HIDE can remove another wedge while this tab is in the background.
  watch(
    [() => visibleSectors.value.length, heldIndex],
    ([, index]) => {
      if (held.value && index >= 0)
        wheelStageRef.value?.restore(index, held.value.landingOffsetRatio)
    },
    { flush: 'post' }
  )

  /** A form-level message without a field (server or network). */
  const formError = ref<string | null>(null)
  const announcement = ref('')
  const phase = ref<'ready' | 'requesting' | 'spinning'>('ready')
  const localSubmitting = computed(() => phase.value === 'requesting')
  const localSpinning = computed(() => phase.value === 'spinning')
  /** The attempt in progress is the second one: its own button reports it. */
  const respinning = ref(false)
  const isLocked = computed(() => phase.value !== 'ready')
  const intro = computed(() => wheelFirst.value && !contactOpen.value && !held.value)
  const offer = computed(() => !!held.value && !localSpinning.value)
  const comparing = computed(() => offer.value && choiceOpen.value && choices.value.length === 2)
  /** A spin_first page opens on the wheel only in a compact container; wide pages show the form. */
  function wheelOpensPage() {
    const root = rootRef.value
    if (quiz.value) return true
    if (!wheelFirst.value || !root) return false
    if (props.campaign.giftMethod && props.campaign.giftMethod !== 'phone') return true
    // The editor scales the finished layout. Container queries use its unscaled width.
    return isCompactCampaignWidth(root.clientWidth)
  }
  /** The wedge the wheel stopped on, lit for a beat before the certificate takes the stage. */
  const landedSectorId = ref<string | null>(null)
  const stageLeaving = ref(false)
  /** How the ticket got on the screen: from the draw, by a claim in place, or by a recovery. */
  const arrival = ref<'draw' | 'claim'>()
  function markClaim() {
    const inPlace = invite.value || (offer.value && !comparing.value)
    arrival.value = inPlace ? 'claim' : 'draw'
  }
  let landingTimer: number | undefined

  let disposed = false
  function resetOffer() {
    clearTimeout(expiry)
    captured = undefined
    fromForm.value = false
    selectedId.value = undefined
    held.value = null
    choiceOpen.value = false
    answers.value = []
  }

  function cancelReveal() {
    wheelStageRef.value?.stop()
    resetOffer()
    clearTimeout(landingTimer)
    landedSectorId.value = null
    stageLeaving.value = false
    announcement.value = ''
    if (localSpinning.value) phase.value = 'ready'
  }

  function changedOffer() {
    cancelReveal()
    formError.value = quiz.value
      ? 'Условия акции изменились. Ответьте на вопросы ещё раз.'
      : 'Условия акции изменились. Проверьте их и подтвердите согласие заново.'
  }

  watch(
    () => props.campaign.revision,
    () => {
      if (props.mode === 'standalone' && props.screenState === 'wheel') changedOffer()
    }
  )

  async function expireOffer() {
    const previous = held.value
    if (!previous) return
    if (isLocked.value) {
      expiry = window.setTimeout(expireOffer, 500)
      return
    }
    phase.value = 'requesting'
    const checked = await props.checkResult?.()
    if (disposed) return
    phase.value = 'ready'
    if (held.value !== previous) return
    const typing = !!rootRef.value
      ?.querySelector('.campaign-actions')
      ?.contains(document.activeElement)
    resetOffer()
    formError.value =
      checked === false
        ? 'Время брони вышло. Не удалось проверить выдачу. Обновите страницу, когда появится связь.'
        : quiz.value
          ? 'Время брони вышло. Ответьте ещё раз, и мы подберём подарок заново.'
          : 'Время брони вышло. Подарок вернулся в розыгрыш. Можно сыграть снова.'
    // On a compact page the claim form folds away again: keep focus on the way back in.
    if (typing && wheelOpensPage())
      void nextTick(() =>
        rootRef.value
          ?.querySelector<HTMLElement>('.campaign-first-action button, .quiz-answer')
          ?.focus()
      )
  }

  // The page enables attempts after probing cookies. A paused or loading campaign
  // may become playable later, without mounting a new component.
  watch(
    [() => props.screenState, () => props.attempt, needsHold, () => props.campaign.revision],
    async ([state, attempt, required], _, onCleanup) => {
      if (
        !import.meta.client ||
        state !== 'wheel' ||
        !attempt ||
        !required ||
        props.mode === 'preview' ||
        held.value ||
        isLocked.value
      )
        return
      let stale = false
      onCleanup(() => {
        stale = true
      })
      const saved = await attempt('restore').catch(() => null)
      if (
        !saved ||
        stale ||
        isLocked.value ||
        held.value ||
        !visibleSectors.value.some((s) => s.id === saved.winningSectorId)
      )
        return
      presentOffer(saved, false)
    },
    { immediate: true, flush: 'post' }
  )
  onBeforeUnmount(() => {
    disposed = true
    resetOffer()
    window.clearTimeout(landingTimer)
  })
  /** How long the guest looks at the winning wedge, and the end of it in which the wheel goes. */
  const LANDING_HOLD_MS = 500
  const STAGE_EXIT_MS = 140

  /**
   * The end of the draw. The winning wedge stays lit for a beat; the letter and the scratch card
   * already show the gift. Then the whole step fades and `reveal` shows the result. The page stays
   * locked throughout, so no second submit can start. Reduced motion reveals at once.
   */
  function landThenReveal(sectorId: string, reveal: () => void) {
    window.clearTimeout(landingTimer)
    const done = () => {
      landedSectorId.value = null
      stageLeaving.value = false
      arrival.value = 'draw'
      reveal()
    }
    if (document.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      done()
      return
    }
    const leave = () => {
      stageLeaving.value = true
      landingTimer = window.setTimeout(done, STAGE_EXIT_MS)
    }
    if (props.campaign.mechanic !== 'wheel') return leave()
    landedSectorId.value = sectorId
    landingTimer = window.setTimeout(leave, LANDING_HOLD_MS - STAGE_EXIT_MS)
  }

  watch(
    () => props.screenState,
    (state) => {
      if (state === 'wheel') return
      cancelReveal()
      phase.value = 'ready'
    }
  )

  function retryWithAnotherPhone() {
    formError.value = null
    emit('stateChange', 'wheel')
    resetOffer()
    contactOpen.value = false
    if (!wheelOpensPage()) void nextTick(() => contactForm.value?.focusPhone())
  }

  watch(
    () => props.screenState,
    (state, previous) => {
      if (state === 'wheel') arrival.value = undefined
      if (
        props.mode === 'standalone' &&
        previous === 'wheel' &&
        state !== 'wheel' &&
        spinRequested.value
      ) {
        const heading = rootRef.value?.querySelector<HTMLElement>('main h1')
        heading?.focus({ preventScroll: true })
        if (props.embedded)
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              const cta = rootRef.value?.querySelector<HTMLElement>('[data-booking]')
              if (cta) void revealInFrame(cta)
            })
          )
        else rootRef.value?.scrollIntoView({ block: 'start', behavior: 'instant' })
      }
    },
    { flush: 'post' }
  )

  // The toolbar is a direct result preview. The campaign's own controls instead rehearse
  // the guest journey, using the same choice and landing as the public page.
  function runPreviewTestSpin() {
    const stage = wheelStageRef.value ?? giftStageRef.value
    const drawn = !invite.value && !quiz.value
    if (props.mode !== 'preview' || isLocked.value || (!stage && drawn)) return
    const prize = props.previewDraw?.simulatePrize(props.campaign)
    if (!prize) return
    if (invite.value) {
      markClaim()
      emit('spinComplete', { sectorId: prize.winningSectorId })
      return
    }
    resetOffer()
    animatePrize(prize, () => emit('spinComplete', { sectorId: prize.winningSectorId }))
  }

  // The editor's «Получение подарка» / «Контактная форма» view opens the claim step. A guest
  // reaches it only after a draw that the page itself shows, so it carries a won gift too.
  // A wide phone-path page shows its form before any draw: that view stays the start screen.
  function previewClaimStep() {
    if (
      props.mode !== 'preview' ||
      !contactOpen.value ||
      props.screenState !== 'wheel' ||
      held.value ||
      isLocked.value ||
      !wheelOpensPage()
    )
      return
    const prize = props.previewDraw?.simulatePrize(props.campaign)
    if (!prize) return
    presentOffer(prize, false)
    // The preview opens directly on the selected gift and the contact form.
    choiceOpen.value = false
  }
  if (props.mode === 'preview') {
    onMounted(previewClaimStep)
    watch(contactOpen, previewClaimStep, { flush: 'post' })
  }

  function submitPreview() {
    if (props.mode !== 'preview' || isLocked.value) return
    if (held.value) {
      markClaim()
      if (selection.value) emit('spinComplete', { sectorId: selection.value.winningSectorId })
    } else if (needsHold.value && !contactOpen.value) void reserve('draw', undefined, true)
    else runPreviewTestSpin()
  }

  function revealActions() {
    const actions = rootRef.value?.querySelector<HTMLElement>('.campaign-actions')
    if (!actions) return
    if (props.embedded) revealInFrame(actions)
    else if (actions.offsetHeight <= (window.visualViewport?.height ?? window.innerHeight))
      actions.scrollIntoView({ block: 'nearest' })
  }

  function showFailure(failure: Extract<SpinSubmitResult, { ok: false }>) {
    if (held.value && wheelFirst.value && failure.code === 'ALREADY_PARTICIPATED') {
      captured = undefined
      fromForm.value = false
      choiceOpen.value = false
      formError.value =
        'По этому номеру подарок уже получен. Проверьте номер или обратитесь к администратору клиники.'
      void nextTick(() => contactForm.value?.focusPhone())
      return
    }
    if (failure.nextState) {
      emit('stateChange', failure.nextState)
      return
    }
    if (failure.code === 'HOLD_EXPIRED') {
      resetOffer()
      void props.checkResult?.()
      emit('offerChanged')
    }
    if (failure.code === 'OFFER_CHANGED') {
      resetOffer()
      emit('offerChanged')
    }
    if (failure.code === 'PHONE_REQUIRED' || failure.code === 'VALIDATION_ERROR') {
      captured = undefined
      choiceOpen.value = false
    }
    formError.value = failure.message
    void nextTick(() => {
      if (failure.code === 'PHONE_REQUIRED') contactForm.value?.focusPhone()
      revealActions()
    })
  }

  function presentOffer(prize: HeldPrize, focus = true) {
    held.value = prize
    selectedId.value = undefined
    choiceOpen.value = prize.canRespin || !!prize.firstPrize
    window.clearTimeout(expiry)
    expiry = window.setTimeout(expireOffer, Math.max(0, prize.expiresAtMs - Date.now()))
    if (focus) focusOffer()
  }
  function focusOffer() {
    void nextTick(() => {
      const title = rootRef.value?.querySelector<HTMLElement>('#campaign-contact-heading')
      title?.focus({ preventScroll: true })
      if (props.embedded && title) void revealInFrame(title)
      else rootRef.value?.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
  }
  function acceptGift() {
    if (isLocked.value || !selection.value) return
    if (props.mode === 'preview' && fromForm.value) submitPreview()
    else if (captured) void handleFormSubmit(captured)
    else {
      formError.value = null
      choiceOpen.value = false
      void nextTick(() => {
        contactForm.value?.focusClaim()
        revealActions()
      })
    }
  }
  async function animatePrize(
    prize: Pick<HeldPrize, 'winningSectorId' | 'landingOffsetRatio'>,
    finish: () => void
  ) {
    if (quiz.value) {
      // Nothing to spin or to open: the questions step back and the ticket takes their place.
      phase.value = 'spinning'
      landThenReveal(prize.winningSectorId, () => {
        phase.value = 'ready'
        if (props.mode === 'standalone') emit('metric', 'wheel_landed')
        finish()
      })
      return
    }
    const index = visibleSectors.value.findIndex((s) => s.id === prize.winningSectorId)
    const wheel = wheelStageRef.value ?? giftStageRef.value
    if (index < 0 || !wheel) {
      finish()
      return
    }
    phase.value = 'spinning'
    const revision = props.campaign.revision
    await nextTick()
    if (disposed || props.campaign.revision !== revision || props.screenState !== 'wheel') {
      phase.value = 'ready'
      return
    }
    announcement.value =
      props.mode === 'preview' && props.campaign.mechanic === 'wheel'
        ? 'Тестовая прокрутка колеса…'
        : revealLabels[props.campaign.mechanic]
    if (props.mode === 'standalone') emit('spinStart')
    const stage = wheelRegion.value
    if (stage && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (window.self === window.top) stage.scrollIntoView({ block: 'nearest' })
      else void revealInFrame(stage)
    }
    wheel.spinTo(
      index,
      () => {
        if (disposed || props.campaign.revision !== revision || props.screenState !== 'wheel')
          return
        landThenReveal(prize.winningSectorId, () => {
          phase.value = 'ready'
          if (props.mode === 'standalone' && !document.hidden) emit('metric', 'wheel_landed')
          finish()
        })
      },
      prize.landingOffsetRatio
    )
  }
  async function reserve(
    action: 'draw' | 'respin',
    contact?: SpinSubmitPayload,
    viaForm = !!contact
  ) {
    if (isLocked.value) return
    const preview = props.mode === 'preview'
    if (!preview && !props.attempt) return
    spinRequested.value = true
    formError.value = null
    respinning.value = action === 'respin'
    phase.value = 'requesting'
    if (!held.value) wheelStageRef.value?.brace()
    const revision = props.campaign.revision
    try {
      const prize = preview
        ? props.previewDraw?.simulatePrize(
            props.campaign,
            action === 'respin' ? held.value : null,
            answers.value
          )
        : await props.attempt?.(
            action,
            contact?.phone,
            contact?.companyWebsite,
            quiz.value ? answers.value : undefined
          )
      // Reduced motion can immediately start a separate claim request in animatePrize.
      phase.value = 'ready'
      if (
        !prize ||
        disposed ||
        props.campaign.revision !== revision ||
        props.screenState !== 'wheel'
      )
        return
      if (contact) captured = contact
      if (viaForm) fromForm.value = true
      if (action === 'respin' && !prize.respun) {
        // Keep the original offer and ask for an explicit claim.
        presentOffer(prize)
        choiceOpen.value = fromForm.value
        formError.value = 'Других подарков сейчас нет. Первый подарок остаётся за вами.'
        return
      }
      animatePrize(prize, () => {
        if (props.campaign.revision !== revision || props.screenState !== 'wheel') return
        presentOffer(prize)
        announcement.value = heldSector.value?.fullTitle ?? 'Подарок выбран'
        if (fromForm.value && !choiceOpen.value) {
          if (preview) submitPreview()
          else if (captured) void handleFormSubmit(captured)
        }
      })
    } catch (error) {
      phase.value = 'ready'
      wheelStageRef.value?.relax()
      if (!disposed && props.screenState === 'wheel') showFailure(participationFailure(error))
    }
  }
  /** An earlier answer may be changed on the way back: what followed it is asked again. */
  function answerQuiz(index: number, id: string) {
    if (isLocked.value) return
    formError.value = null
    answers.value = [...answers.value.slice(0, index), id]
    if (answers.value.length === props.campaign.quiz?.length) void reserve('draw')
  }
  async function handleFormSubmit(payload: SpinSubmitPayload) {
    if (isLocked.value || props.mode !== 'standalone' || !props.onSubmitSpin) return
    if (!held.value && needsHold.value) {
      await reserve('draw', payload)
      return
    }
    spinRequested.value = true
    formError.value = null
    respinning.value = false
    phase.value = 'requesting'
    if (!held.value) wheelStageRef.value?.brace()
    const chosen = selection.value
    if (held.value && !chosen) {
      phase.value = 'ready'
      return
    }
    const requested = chosen
      ? { sectorId: chosen.winningSectorId, respun: chosen.respun }
      : undefined
    try {
      const result = await props.onSubmitSpin({ ...payload, selection: requested })
      if (disposed || props.screenState !== 'wheel') return
      if (!result.ok) {
        wheelStageRef.value?.relax()
        showFailure(result)
        return
      }
      clearTimeout(expiry)
      captured = undefined
      const finish = () => {
        announcement.value = `Ваш подарок — ${result.entitlement.fullTitle}`
        emit('spinComplete', { sectorId: result.winningSectorId, entitlement: result.entitlement })
      }
      if (requested || result.replayed || invite.value) {
        markClaim()
        finish()
      } else animatePrize(result, finish)
    } catch (error) {
      wheelStageRef.value?.relax()
      showFailure(participationFailure(error))
    } finally {
      if (localSubmitting.value) phase.value = 'ready'
    }
  }

  return {
    rootRef,
    wheelRegion,
    contactForm,
    wheelFirst,
    wheelOpensPage,
    held,
    offer,
    comparing,
    choiceOpen,
    choices,
    selectedId,
    selection,
    fromForm,
    heldSector,
    wheelStageRef,
    giftStageRef,
    formError,
    announcement,
    localSubmitting,
    localSpinning,
    respinning,
    intro,
    landedSectorId,
    stageLeaving,
    stageExitMs: STAGE_EXIT_MS,
    arrival,
    spinRequested,
    isLocked,
    visibleSectors,
    retryWithAnotherPhone,
    runPreviewTestSpin,
    submitPreview,
    reserve,
    acceptGift,
    quiz,
    answers,
    answerQuiz,
    handleFormSubmit,
    showFailure,
  }
}
