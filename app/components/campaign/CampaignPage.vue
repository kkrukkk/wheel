<script setup lang="ts">
import { botLabels, guestBotChannels, type BotChannel } from '~~/shared/domain/gift-delivery'
import CampaignConditions from './CampaignConditions.vue'
import GiftFace from './GiftFace.vue'
import { Check, Gift, ReceiptRussianRuble, RotateCcw } from '@lucide/vue'
import CampaignContactForm from './CampaignContactForm.vue'
import {
  useCampaignDraw,
  type SpinSubmitPayload,
  type SpinSubmitResult,
} from '~/composables/useCampaignDraw'
import CampaignBrand from './CampaignBrand.vue'
import CampaignMessage from './CampaignMessage.vue'
import { campaignBackdrop } from '~/utils/campaignBackdrop'
import CertificateCard from '~/components/campaign/CertificateCard.vue'
import UiSkeleton from '~/components/ui/UiSkeleton.vue'
import GiftReveal from './GiftReveal.vue'
import {
  mechanicLabels,
  revealLabels,
  SCRATCH_SKIP_LABEL as SKIP_LABEL,
} from '~~/shared/domain/mechanic'
import WheelStage from '~/components/wheel/WheelStage.vue'

import type {
  CampaignViewModel,
  EntitlementStatus,
  PublicScreenState,
} from '~~/shared/constants/presets'

import { typo } from '~~/shared/domain/typography'
import { prizeLimits, prizeSubtitle } from '~~/shared/domain/public-terms'
import type { previewDraw as previewResult } from '~/utils/campaignPreview'
import type { HeldPrize, EntitlementViewDTO, PublicEvent } from '~~/shared/schemas/public'

const props = withDefaults(
  defineProps<{
    campaign: CampaignViewModel
    mode?: 'standalone' | 'preview'
    embedded?: boolean
    cookiesBlocked?: boolean
    screenState?: PublicScreenState
    resultStatus?: EntitlementStatus
    wonSectorId?: string | null

    entitlement?: EntitlementViewDTO | null
    attempt?: (
      action: 'draw' | 'restore' | 'respin',
      phone?: string,
      companyWebsite?: string
    ) => Promise<HeldPrize | null>
    checkResult?: () => Promise<boolean>
    giftLink?: (channel: BotChannel, prize: HeldPrize) => Promise<string>
    onSubmitSpin?: (payload: SpinSubmitPayload) => Promise<SpinSubmitResult>

    previewDraw?: typeof previewResult
    selectedSectorId?: string | null
    editPrize?: (id: string) => void
    /** Skeleton shape while loading: certificate card during recovery, wheel otherwise. */
    loadingVariant?: 'wheel' | 'result'
  }>(),
  {
    mode: 'standalone',
    embedded: false,
    cookiesBlocked: false,
    screenState: 'wheel',
    resultStatus: 'ISSUED',
    wonSectorId: null,
    entitlement: null,
    checkResult: undefined,
    giftLink: undefined,
    onSubmitSpin: undefined,
    attempt: undefined,
    previewDraw: undefined,
    selectedSectorId: null,
    editPrize: undefined,
    loadingVariant: 'wheel',
  }
)

const emit = defineEmits<{
  metric: [event: PublicEvent, kind?: string]
  offerChanged: []
  spinStart: []
  spinComplete: [
    payload: {
      sectorId: string
      entitlement?: EntitlementViewDTO
    },
  ]
  stateChange: [nextState: PublicScreenState]
  sqnsClick: []
}>()

const contactOpen = defineModel<boolean>('contactOpen', { default: false })
const {
  rootRef,
  wheelRegion,
  contactForm,
  wheelFirst,
  wheelOpensPage,
  held,
  choiceOpen,
  choices,
  selectedId,
  selection,
  fromForm,
  canGoBack,
  linkRequested,
  returnToChoice,
  heldSector,
  wheelStageRef,
  giftStageRef,
  formError,
  announcement,
  localSubmitting,
  localSpinning,
  intro,
  landedSectorId,
  stageLeaving,
  certificateArriving,
  isLocked,
  visibleSectors,
  retryWithAnotherPhone,
  runPreviewTestSpin,
  submitPreview,
  reserve,
  acceptGift,
  handleFormSubmit,
  showFailure,
} = useCampaignDraw(props, contactOpen, emit)

useDrawMotion(localSpinning, rootRef, wheelRegion)

const drawingLabel = computed(() =>
  localSpinning.value ? revealLabels[props.campaign.mechanic] : 'Выбираем подарок…'
)
const unsealing = computed(() => localSpinning.value && props.campaign.mechanic === 'envelope')
const scratching = computed(() => localSpinning.value && props.campaign.mechanic === 'scratch')
/** While the foil fades after «Открыть без стирания», the skip stays (and keeps focus) but is spent. */
const skipSpent = computed(() => scratching.value && !giftStageRef.value?.armed)
const introCta = useTemplateRef<HTMLButtonElement>('introCta')
function startGift() {
  if (isLocked.value || held.value) return
  if (intro.value && wheelOpensPage()) {
    void reserve('draw')
    // The card button goes away once the draw starts; keep keyboard focus on the skip.
    void nextTick(() => {
      if (document.activeElement === document.body) introCta.value?.focus({ preventScroll: true })
    })
  } else contactForm.value?.handleFormSubmit()
}

const offer = computed(() => !!held.value && !localSpinning.value)
const secondAttempt = computed(() => localSpinning.value && !!held.value)
const comparing = computed(() => offer.value && choiceOpen.value && choices.value.length === 2)
const respinLabel = computed(
  () =>
    ({
      wheel: 'Крутить ещё раз',
      envelope: 'Открыть второй конверт',
      scratch: 'Получить вторую открытку',
    })[props.campaign.mechanic]
)
const showCountdown = computed(
  () =>
    !held.value &&
    props.campaign.showCountdown &&
    props.screenState === 'wheel' &&
    !!props.campaign.countdownLabel
)
const backdrop = computed(() => campaignBackdrop(props.campaign))
/** A headline past two display lines steps down a size, so the form keeps the first screen. */
const isLongHeadline = computed(() => props.campaign.headline.length > 48)
const botMode = computed(() => !!props.campaign.giftMethod && props.campaign.giftMethod !== 'phone')
const introHint = computed(() => {
  const channels = botMode.value ? guestBotChannels(props.campaign) : []
  if (!channels.length) return 'Телефон нужен, чтобы забрать подарок'
  return 'Получите подарок в ' + channels.map((channel) => botLabels[channel]).join(' или ')
})
const enabledFormFields = computed(() => props.campaign.formFields.filter((item) => item.enabled))

const effectiveWonSector = computed(() => {
  const targetId = props.entitlement?.sectorId || props.wonSectorId || props.selectedSectorId
  if (targetId) {
    const found = props.campaign.sectors.find((s) => s.id === targetId)
    if (found) return found
  }
  return props.campaign.sectors[0]
})

const certificateCode = computed(() =>
  props.mode === 'preview' ? props.previewDraw?.code : props.entitlement?.code
)
const isResultActive = computed(() => props.screenState === 'result')

const contentTag = computed(() => (props.mode === 'preview' ? 'section' : 'main'))
// The constructor owns the page's h1; its preview sits one level below.
const headingTag = computed(() => (props.mode === 'preview' ? 'h2' : 'h1'))
const message = computed(() => {
  const { campaign } = props
  switch (props.screenState) {
    case 'prestart':
      return {
        state: 'prestart' as const,
        title:
          campaign.startsAtLabel === 'Открыта'
            ? 'Акция скоро начнётся'
            : 'Акция начнётся ' + campaign.startsAtLabel,
        description: 'Начало в 00:00 по Москве. Записаться в клинику можно уже сейчас.',
      }
    case 'paused':
      return {
        state: 'paused' as const,
        title: 'Акция на паузе',
        description: 'Загляните чуть позже. Выданные сертификаты продолжают действовать.',
      }
    case 'exhausted':
      return {
        state: 'exhausted' as const,
        title: 'Все подарки разобрали',
        description: 'Выданные сертификаты продолжают действовать до указанной на них даты.',
      }
    case 'ended':
      return {
        state: 'ended' as const,
        title: campaign.customEndedHeadline || 'Акция завершена',
        description:
          campaign.customEndedDescription ||
          'Если вы получили сертификат, им можно воспользоваться до указанной на нём даты.',
      }
    case 'already-participated':
      return {
        state: 'already-participated' as const,
        title: 'Повторное участие недоступно',
        description:
          'По этому номеру уже участвовали. Администратор может найти выданный сертификат по телефону.',
      }
    case 'maintenance':
      return {
        state: 'maintenance' as const,
        title: 'Страница временно недоступна',
        description: 'Идёт плановое обновление. Записаться в клинику можно онлайн или по телефону.',
      }
    default:
      return null
  }
})

defineExpose({
  triggerTestSpin: runPreviewTestSpin,
})
</script>

<template>
  <div
    ref="rootRef"
    data-surface="campaign"
    :data-preset="campaign.presetId"
    v-bind="backdrop"
    class="campaign-page-root @container relative isolate flex flex-col antialiased"
    :class="[
      {
        'campaign-live': mode === 'standalone',
        'campaign-embedded': embedded,
        'campaign-multifield': enabledFormFields.length > 1 && !botMode,
      },
      mode === 'standalone' && !embedded ? 'min-h-dvh' : 'min-h-full',
    ]"
  >
    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

    <header v-if="showCountdown || (!embedded && campaign.showLogo)" class="campaign-header">
      <!-- One header on every step: the logo keeps its place when the date goes away. -->
      <div class="campaign-header-inner">
        <div class="flex min-w-0 items-center">
          <CampaignBrand
            v-if="campaign.showLogo && !embedded"
            :campaign="campaign"
            class="h-6 w-auto max-w-full @3xl:h-7"
          />
        </div>

        <div
          v-if="showCountdown"
          class="ms-auto whitespace-nowrap text-label tabular-nums text-[var(--cmp-header-ink,var(--cmp-ink-secondary))] @3xl:text-body"
        >
          <span class="sr-only">Срок акции:</span>
          <span>{{ campaign.countdownLabel }}</span>
        </div>
      </div>
    </header>

    <!-- STATE: BRANDED LOADING SKELETON (Zero CLS) -->
    <component
      :is="contentTag"
      v-if="screenState === 'loading'"
      class="campaign-stage"
      :class="{
        'campaign-stage--form': loadingVariant !== 'result',
      }"
      aria-busy="true"
      aria-label="Загрузка акции"
    >
      <div v-if="loadingVariant === 'result'" class="ticket-layout">
        <div class="campaign-ticket">
          <div class="gift-face">
            <UiSkeleton height-class="h-5" width-class="w-28" />
            <UiSkeleton height-class="h-12" width-class="w-44" />
            <UiSkeleton height-class="h-5" width-class="w-3/4" />
            <UiSkeleton height-class="h-4" width-class="w-48" />
          </div>
          <div class="ticket-actions gap-4">
            <UiSkeleton height-class="h-5" width-class="w-28" />
            <UiSkeleton height-class="h-12 @min-[68rem]:h-[3.25rem]" rounded-class="rounded-card" />
            <UiSkeleton height-class="h-12 @min-[68rem]:h-[3.25rem]" rounded-class="rounded-full" />
            <UiSkeleton width-class="w-2/3" />
          </div>
        </div>
      </div>
      <!-- Same frame and grid areas as the live page, so the swap does not move anything. -->
      <div v-else class="campaign-participation" :class="{ 'campaign-spin-first': wheelFirst }">
        <div class="campaign-wheel">
          <div
            class="campaign-wheel-size campaign-paper-frame mx-auto w-full"
            :data-mechanic="campaign.mechanic"
          >
            <UiSkeleton
              :height-class="campaign.mechanic === 'wheel' ? 'aspect-square' : 'aspect-[540/340]'"
              :rounded-class="campaign.mechanic === 'wheel' ? 'rounded-full' : 'rounded-card'"
            />
          </div>
        </div>
        <div class="campaign-form-stage">
          <!-- The headline is already known: set it as text, so its line count matches. -->
          <p
            aria-hidden="true"
            class="reme-display campaign-headline campaign-caption"
            :class="{ 'campaign-headline--long': isLongHeadline }"
          >
            {{ typo(campaign.headline) }}
          </p>
          <UiSkeleton
            v-if="intro"
            class="campaign-action-skeleton"
            :class="{ 'campaign-first-action': !botMode }"
            height-class="h-12 @min-[68rem]:h-[3.25rem]"
            rounded-class="rounded-full"
          />
          <div v-if="!intro || !botMode" class="grid" :class="{ 'campaign-contact--later': intro }">
            <div class="grid gap-2">
              <UiSkeleton
                v-for="field in enabledFormFields"
                :key="field.id"
                height-class="h-12 @min-[68rem]:h-[3.25rem]"
                rounded-class="rounded-card"
              />
            </div>
            <div class="mb-2 flex min-h-12 items-center @min-[68rem]:min-h-[3.25rem]">
              <UiSkeleton height-class="h-4" width-class="w-56" />
            </div>
            <UiSkeleton height-class="h-12 @min-[68rem]:h-[3.25rem]" rounded-class="rounded-full" />
          </div>
        </div>
      </div>
    </component>

    <CampaignMessage
      v-else-if="message"
      v-bind="message"
      :booking-url="campaign.sqnsBookingUrl"
      :preview="mode === 'preview'"
      @sqns-click="emit('sqnsClick')"
    >
      <template v-if="screenState === 'already-participated' && mode === 'standalone'" #secondary>
        <button type="button" class="campaign-text-link text-data" @click="retryWithAnotherPhone">
          Ввести другой номер
        </button>
      </template>
    </CampaignMessage>

    <!-- STATE: TROPHY RESULT CERTIFICATE -->
    <component :is="contentTag" v-else-if="isResultActive" class="campaign-stage relative">
      <CertificateCard
        v-if="entitlement || (certificateCode && effectiveWonSector)"
        :key="entitlement?.id ?? certificateCode + (effectiveWonSector?.id ?? '')"
        :campaign="campaign"
        :sector="effectiveWonSector"
        :code="certificateCode ?? ''"
        :entitlement="entitlement"
        :entitlement-status="resultStatus"
        :cookies-blocked="cookiesBlocked"
        :arriving="certificateArriving"
        :heading-tag="headingTag"
        @metric="emit('metric', $event)"
        @sqns-click="emit('sqnsClick')"
      />
      <component
        :is="headingTag"
        v-else
        class="reme-display px-[var(--cmp-gutter)] text-center text-title"
      >
        Добавьте приз для предпросмотра сертификата
      </component>
    </component>

    <!-- STATE: ACTIVE FORM & WHEEL -->
    <component
      :is="contentTag"
      v-else
      class="campaign-stage"
      :class="{ 'campaign-stage--form': !offer }"
    >
      <div
        :class="
          offer
            ? 'ticket-layout'
            : [
                'campaign-participation',
                {
                  'campaign-spin-first': wheelFirst,
                  'campaign-leaving': stageLeaving,
                  'opening-envelope': unsealing,
                  'scratching-card': scratching,
                  'campaign-second-attempt': secondAttempt,
                },
              ]
        "
      >
        <section
          data-contact-form
          :class="
            offer ? (comparing ? 'prize-comparison' : 'campaign-ticket') : 'campaign-form-stage'
          "
          :inert="unsealing || undefined"
          aria-labelledby="campaign-contact-heading"
        >
          <GiftFace
            v-if="offer && !comparing && heldSector"
            :prize="heldSector"
            :heading-tag="headingTag"
            title="Ваш подарок"
          />
          <div v-else class="campaign-caption">
            <component
              :is="headingTag"
              id="campaign-contact-heading"
              tabindex="-1"
              class="reme-display campaign-headline"
              :class="{ 'campaign-headline--long': isLongHeadline && !held }"
            >
              {{
                unsealing
                  ? 'Открываем конверт…'
                  : scratching
                    ? 'Сотрите золотой слой'
                    : comparing
                      ? 'Выберите подарок'
                      : held
                        ? 'Вторая попытка'
                        : typo(campaign.headline)
              }}
            </component>
          </div>
          <div
            class="campaign-actions"
            :class="{ 'ticket-actions': offer && !comparing }"
            :aria-busy="localSubmitting || undefined"
          >
            <div
              v-if="comparing"
              class="prize-options"
              role="radiogroup"
              aria-labelledby="campaign-contact-heading"
            >
              <label v-for="prize in choices" :key="prize.id" class="prize-option ticket-actions">
                <input
                  v-model="selectedId"
                  type="radio"
                  class="sr-only"
                  name="gift"
                  :value="prize.id"
                  :disabled="isLocked"
                />
                <svg
                  class="prize-lines"
                  aria-hidden="true"
                  viewBox="0 0 100 100"
                  fill="none"
                  stroke="currentColor"
                >
                  <path v-for="i in 15" :key="i" :d="`M${i * 3} 0 Q 60 47 100 ${50 + i * 3}`" />
                </svg>
                <span class="prize-mark" aria-hidden="true"
                  ><Check v-if="selectedId === prize.id" class="size-4"
                /></span>
                <span
                  class="reme-display gift-amount"
                  :class="{ 'gift-amount-long': prize.shortLabel.length > 8 }"
                  >{{ typo(prize.shortLabel) }}</span
                >
                <span v-if="prizeSubtitle(prize)" class="gift-subtitle">{{
                  typo(prizeSubtitle(prize))
                }}</span>
                <span v-if="prizeLimits(prize).length" class="gift-limits">
                  <span v-for="limit in prizeLimits(prize)" :key="limit" class="flex gap-2"
                    ><component
                      :is="limit === prize.benefitLabel ? Gift : ReceiptRussianRuble"
                      aria-hidden="true"
                    />{{ typo(limit) }}</span
                  >
                </span>
              </label>
            </div>
            <div v-if="secondAttempt && heldSector && !scratching" class="saved-prize">
              <p class="saved-label">
                <Check class="size-4" aria-hidden="true" />Первый подарок сохранён
              </p>
              <p class="reme-display saved-amount tabular-nums">
                {{ typo(heldSector.shortLabel) }}
              </p>
              <p v-if="prizeSubtitle(heldSector)" class="gift-subtitle">
                {{ typo(prizeSubtitle(heldSector)) }}
              </p>
            </div>
            <div v-if="scratching" class="scratch-instructions">
              <p class="hidden @min-[56rem]:block">
                Проведите по открытке пальцем или с зажатой кнопкой мыши.
              </p>
              <button
                type="button"
                class="campaign-text-link campaign-skip w-full"
                :aria-disabled="skipSpent || undefined"
                @click="giftStageRef?.uncover()"
              >
                {{ SKIP_LABEL }}
              </button>
            </div>
            <div
              v-else-if="intro"
              class="campaign-first-action"
              :class="{ 'campaign-bot-intro': botMode }"
            >
              <button
                ref="introCta"
                type="button"
                class="campaign-cta w-full"
                :aria-disabled="isLocked || undefined"
                :aria-busy="isLocked || undefined"
                @click="reserve('draw')"
              >
                {{ isLocked ? drawingLabel : typo(campaign.ctaLabel) }}
              </button>
              <p class="text-label mt-2 text-balance">{{ typo(introHint) }}</p>
              <p
                v-if="formError"
                role="alert"
                class="mt-2 text-label text-[var(--cmp-form-danger-ink)]"
              >
                {{ formError }}
              </p>
            </div>
            <div v-else-if="choiceOpen" class="campaign-choice grid gap-2">
              <template v-if="localSpinning">
                <p class="draw-progress">
                  <span
                    class="size-4 shrink-0 rounded-full border-2 border-current border-t-transparent animate-spin"
                    aria-hidden="true"
                  />
                  {{ drawingLabel }}
                </p>
              </template>
              <template v-else>
                <button
                  type="button"
                  class="campaign-cta w-full"
                  :disabled="!selection || isLocked"
                  @click="acceptGift"
                >
                  {{
                    localSubmitting
                      ? drawingLabel
                      : fromForm
                        ? 'Получить сертификат'
                        : comparing
                          ? 'Забрать подарок'
                          : 'Забрать этот подарок'
                  }}
                </button>
                <button
                  v-if="held?.canRespin"
                  type="button"
                  class="campaign-cta choice-alternative w-full"
                  :disabled="isLocked"
                  @click="reserve('respin')"
                >
                  <RotateCcw aria-hidden="true" class="size-4 shrink-0" />
                  {{ respinLabel }}
                </button>
              </template>
            </div>
            <!-- A spin_first page keeps its form while the wheel opens a compact page; a wide page
                 shows it from the start, and its button reserves the gift and claims it in one go. -->
            <CampaignContactForm
              v-if="!botMode || !intro"
              v-show="!choiceOpen && !scratching"
              :key="campaign.giftMethod"
              ref="contactForm"
              :gift-link="giftLink"
              :prize="selection"
              :check-result="checkResult"
              :class="{ 'campaign-contact--later': intro }"
              :campaign="campaign"
              :local-submitting="localSubmitting"
              :local-spinning="localSpinning"
              :preview="mode === 'preview'"
              :claim="!!held || (wheelFirst && !intro)"
              :form-error="formError"
              @link-failure="showFailure"
              @link-lock="linkRequested = $event"
              @clear-error="formError = null"
              @announce="announcement = $event"
              @metric="(event, kind) => emit('metric', event, kind)"
              @test-spin="submitPreview"
              @submit-spin="handleFormSubmit"
            />
            <button
              v-if="canGoBack"
              type="button"
              class="campaign-text-link mt-1"
              :disabled="isLocked"
              @click="returnToChoice"
            >
              Вернуться к выбору
            </button>
            <p
              v-if="choiceOpen && formError"
              role="alert"
              class="mt-2 text-label text-[var(--cmp-form-danger-ink)]"
            >
              {{ formError }}
            </p>
          </div>
        </section>

        <section
          v-show="!offer"
          class="campaign-wheel"
          :aria-label="
            campaign.mechanic === 'wheel' ? 'Колесо подарков' : mechanicLabels[campaign.mechanic]
          "
        >
          <ol class="sr-only">
            <li v-for="sector in visibleSectors" :key="sector.id">
              {{ sector.fullTitle }}.
              {{ sector.isDepleted ? 'Разобран' : prizeLimits(sector).join('. ') }}
            </li>
          </ol>
          <div
            :key="campaign.revision"
            ref="wheelRegion"
            class="campaign-wheel-size relative mx-auto w-full scroll-mt-3"
          >
            <GiftReveal
              v-if="campaign.mechanic !== 'wheel'"
              ref="giftStageRef"
              :mechanic="campaign.mechanic"
              :sectors="visibleSectors"
              :preset="campaign.presetId"
              :held-id="held?.winningSectorId"
              :offer="offer"
              :locked="isLocked"
              @start="startGift"
            />
            <WheelStage
              v-else
              ref="wheelStageRef"
              size-class="w-full"
              :sectors="visibleSectors"
              :rim-style="campaign.rimStyle"
              :text-mode="campaign.textMode"
              :selected-sector-id="selectedSectorId"
              :edit-prize="
                mode === 'preview' && !held && !isLocked && !landedSectorId ? editPrize : undefined
              "
              :landed-sector-id="landedSectorId || (!isLocked && held?.winningSectorId) || null"
            />
          </div>
        </section>
      </div>
    </component>
    <footer
      v-if="screenState === 'wheel' && (campaign.rulesSummaryText || campaign.rulesUrl)"
      class="space-y-1 bg-[var(--cmp-canvas)] px-[var(--cmp-gutter)] py-3 text-center text-label text-[var(--cmp-ink-secondary)]"
    >
      <CampaignConditions :terms="campaign" />
    </footer>
  </div>
</template>

<style scoped>
/* The wheel steps back at the end of the landing beat, just before the certificate. */
@keyframes campaign-leave {
  to {
    opacity: 0;
    transform: scale(0.985);
  }
}

.campaign-leaving {
  animation: campaign-leave var(--duration-base) var(--ease-out-standard) both;
  pointer-events: none;
}

/* The falling pocket must leave the stage before it reaches the campaign terms. */
.campaign-stage:has(.opening-envelope) {
  overflow: clip;
}

/* The form stays mounted so a retry never loses contact or consent. */
.opening-envelope .campaign-form-stage {
  opacity: 0;
  pointer-events: none;
}
@media (prefers-reduced-motion: no-preference) {
  .opening-envelope .campaign-form-stage {
    transition: opacity var(--duration-base);
  }
  .scratching-card .campaign-caption,
  .scratch-instructions {
    animation: reme-fade-in var(--duration-base) both;
  }
}
.campaign-headline:focus {
  outline: none;
}
.campaign-first-action p:not([role='alert']) {
  color: var(--cmp-ink-secondary);
}
.campaign-second-attempt .campaign-actions {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: clamp(0.75rem, 1.5cqw, 1.25rem);
}
.saved-label,
.draw-progress {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.draw-progress {
  font-size: var(--text-data);
}
.saved-prize {
  display: grid;
  gap: 0.625rem;
  padding-block: 1.375rem 1.5rem;
  border-block: 1px solid color-mix(in srgb, currentColor 24%, transparent);
  overflow-wrap: anywhere;
}
.saved-label {
  color: var(--cmp-ink-secondary);
  font-size: var(--text-data);
}
.saved-amount {
  font-size: clamp(2rem, 3.25cqw, 2.875rem);
  line-height: 1.05;
  letter-spacing: -0.035em;
  color: var(--cmp-accent);
}
@container campaign-page (width < 56rem) {
  .saved-prize {
    gap: 0.5rem;
    padding-block: clamp(1rem, 5cqw, 1.5rem);
  }
  .saved-amount {
    font-size: clamp(2rem, 10cqw, 2.625rem);
  }
  .scratch-instructions .campaign-skip {
    padding-inline: 0;
  }
  .campaign-second-attempt .draw-progress {
    font-size: var(--text-label);
  }
  /* In spin-first mode this summary sits below the wheel, close to the bottom edge. */
  .campaign-spin-first .saved-prize {
    padding-block: 0 0.625rem;
    gap: 0.25rem;
    border-block-start: 0;
  }
  .campaign-spin-first .saved-amount {
    font-size: var(--text-title);
  }
  .campaign-spin-first .gift-subtitle {
    font-size: var(--text-data);
  }
}
.prize-options {
  --choice-focus: var(--cmp-ink);
  display: grid;
  gap: 0.875rem;
  margin-bottom: 0.875rem;
}
.prize-option {
  position: relative;
  justify-content: flex-start;
  overflow: hidden;
  min-height: clamp(8rem, 37cqw, 10rem);
  gap: 0.625rem;
  border-radius: var(--radius-card-token);
  cursor: pointer;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--cmp-ticket-action) 56%, transparent);
}
.prize-option:has(:focus-visible) {
  outline: 2px solid var(--choice-focus);
  outline-offset: 3px;
}
@media (hover: hover) and (pointer: fine) {
  .prize-option:hover:not(:has(:checked, :disabled)) {
    box-shadow: inset 0 0 0 2px var(--cmp-cta-bg);
  }
}
.prize-option:has(:checked) {
  background: color-mix(in srgb, var(--cmp-cert-stub-bg) 91%, white);
  box-shadow: inset 0 0 0 3px var(--cmp-cta-bg);
}
.prize-lines {
  position: absolute;
  top: 0;
  right: 0;
  width: 6rem;
  color: var(--cmp-cta-bg);
  opacity: 0.26;
  stroke-width: 0.55;
  pointer-events: none;
}
.prize-mark {
  position: absolute;
  top: 1.5rem;
  right: 1.25rem;
  display: grid;
  place-items: center;
  width: 1.5rem;
  height: 1.5rem;
  border-radius: 50%;
  border: 1px solid var(--cmp-cta-bg);
  background: var(--cmp-cert-stub-bg);
}
.prize-option:has(:checked) .prize-mark {
  color: var(--cmp-cta-ink);
  background: var(--cmp-cta-bg);
}
.prize-option .gift-amount {
  color: var(--cmp-cta-bg);
  padding-inline-end: 2rem;
  font-size: clamp(2.125rem, 11cqw, 3rem);
}
.prize-option .gift-amount-long {
  font-size: 2rem;
}
.prize-option .gift-limits {
  margin-top: auto;
  border-color: color-mix(in srgb, var(--cmp-ticket-action) 45%, transparent);
}
/* No plate on a photo: the same soft paper halo that keeps the form's heading legible. */
.campaign-page-root[data-backdrop='photo'] .prize-comparison .campaign-headline {
  text-shadow:
    0 0 0.045em var(--cmp-canvas),
    0 0 0.18em var(--cmp-canvas);
}
.prize-comparison .campaign-headline {
  font-size: clamp(1.875rem, 8.25cqw, 3rem);
  margin-bottom: 1.5rem;
}
.prize-comparison .campaign-choice {
  max-width: 25rem;
  margin: auto;
}
.prize-comparison .campaign-cta:disabled {
  background: var(--cmp-cta-disabled-bg, #d3d3ce);
  color: var(--cmp-cta-disabled-ink, #444841);
  opacity: 1;
  box-shadow: none;
  cursor: default;
}
@container campaign-page (min-width:56rem) {
  .prize-option .gift-amount {
    padding-inline-end: 2.75rem;
  }
  .prize-options {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 1.5rem;
    margin-bottom: 1.5rem;
  }
  .prize-comparison .campaign-headline {
    text-align: center;
  }
}
@container campaign-page (width < 24rem) {
  .prize-option {
    gap: 0.5rem;
  }
  .prize-option .gift-limits {
    padding-top: 0.5rem;
  }
  .prize-comparison .campaign-headline {
    margin-bottom: 1rem;
  }
}
.choice-alternative {
  --cmp-cta-ink: var(--cmp-ink);
  --cmp-cta-bg: transparent;
  --cmp-cta-bg-hover: color-mix(in srgb, currentColor 8%, transparent);
  --shadow-campaign-cta: none;
  --shadow-campaign-cta-hover: none;
  border-color: currentColor;
}

.campaign-choice p {
  text-align: center;
  color: var(--cmp-ink-secondary);
}
.campaign-actions {
  scroll-margin-block-end: 0.5rem;
}

/* spin_first: a compact page opens on the wheel and keeps the form for the claim; a wide page,
   where the form stands beside the wheel anyway, starts with the form. */
@container campaign-page (width < 56rem) {
  .campaign-contact--later {
    display: none;
  }
}
@container campaign-page (min-width: 56rem) {
  .campaign-first-action:not(.campaign-bot-intro) {
    display: none;
  }
}
.campaign-stage {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
}

.campaign-participation {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: 'form' 'wheel';
  inline-size: min(100%, var(--cmp-content-width));
  margin-inline: auto;
  padding-inline: var(--cmp-gutter);
}

.campaign-headline {
  margin-block-end: clamp(0.5rem, calc(var(--campaign-viewport-height, 100svh) - 40rem), 1rem);
  font-size: clamp(var(--text-title-lg), 10.15cqw, 2.875rem);
  font-weight: 400;
  line-height: 1.08;
  letter-spacing: -0.035em;
  overflow-wrap: break-word;
  text-wrap: balance;
}

.campaign-headline--long {
  font-size: var(--text-title-lg);
  line-height: 1.12;
  letter-spacing: -0.025em;
}

.campaign-wheel {
  grid-area: wheel;
  align-self: center;
  min-inline-size: 0;
}

.campaign-wheel-size {
  max-width: var(--campaign-wheel-size);
}

.campaign-form-stage {
  grid-area: form;
  inline-size: min(100%, 27.5rem);
  margin-inline: auto;
  min-inline-size: 0;
  --cmp-panel-ink: var(--cmp-ink);
  --cmp-panel-ink-muted: var(--cmp-ink-secondary);
  --cmp-form-danger-ink: var(--cmp-danger-ink);
  --surface-focus: var(--cmp-ink);
  color: var(--cmp-ink);
}

@media (prefers-reduced-motion: reduce) {
  .campaign-leaving {
    animation-name: reme-fade-out;
  }
}

@container campaign-page (width < 56rem) {
  /* A phone stacks three areas on one centre axis with the logo and the wheel. Modes only
     reorder them: the form first, the wheel first, and the claim after a wheel-first draw. */
  .campaign-participation {
    /* The opening wheel fills the compact content area. */
    --campaign-wheel-size: min(86cqw, 27.5rem);
    grid-template-areas: 'title' 'action' 'wheel';
    gap: var(--stage-gap);
    padding-block: var(--stage-top) 1rem;
  }
  .campaign-spin-first,
  .scratching-card {
    grid-template-areas: 'title' 'wheel' 'action';
  }

  .campaign-form-stage {
    display: contents;
  }
  .campaign-caption {
    grid-area: title;
    inline-size: min(100%, 27.5rem);
    justify-self: center;
  }
  .campaign-form-stage > :not(.campaign-caption) {
    grid-area: action;
    inline-size: min(100%, 27.5rem);
    justify-self: center;
  }
  .opening-envelope {
    grid-template-areas: 'wheel';
    padding-top: max(2rem, calc((var(--stage-height) - var(--campaign-wheel-size) - 3.5rem) / 2));
  }
  .opening-envelope .campaign-form-stage {
    display: none;
  }
  .scratching-card .campaign-headline {
    font-size: clamp(1.375rem, 6.5cqw, 1.875rem);
    min-height: 0;
  }
  .campaign-first-action {
    text-align: center;
  }
  .campaign-headline {
    margin: 0;
  }
  /* Keep both spins on the same axis when the two-line greeting changes to one line. */
  .campaign-spin-first:not(.scratching-card) .campaign-headline {
    min-height: 2lh;
  }
}
@container campaign-page (width < 32rem) {
  /* A phone starts every screen on the same line: the form, the certificate and the notices. */
  .campaign-stage {
    justify-content: flex-start;
  }
  /* Keep the wheel centred and clear of both actions. */
  .campaign-spin-first .campaign-wheel {
    margin-inline: calc(0.75rem - var(--cmp-gutter));
  }
}
@container campaign-page (min-width: 56rem) {
  .campaign-participation {
    grid-template: 'wheel panel' auto / minmax(0, 1.1fr) minmax(22rem, 1fr);
    align-items: start;
    gap: 0.75rem clamp(2rem, 5cqw, 5rem);
    /* Centre the wheel box under the 4.5rem header once, by the device, not by the content: a
       taller panel then grows downwards instead of pulling the whole stage up. */
    padding-block: max(
        clamp(1rem, calc(var(--stage-height) * 0.04), 3rem),
        calc((var(--stage-height) - 4.5rem - var(--campaign-wheel-size)) / 2)
      )
      clamp(1rem, calc(var(--stage-height) * 0.04), 3rem);
    --campaign-wheel-size: clamp(25rem, 39.25cqw, 35.25rem);
  }
  .campaign-stage--form {
    justify-content: flex-start;
  }
  /* The envelope and the card are shorter than the wheel: centre them in the wheel's square. */
  .campaign-wheel {
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-self: start;
    justify-self: start;
    inline-size: min(100%, var(--campaign-wheel-size));
    min-block-size: var(--campaign-wheel-size);
  }
  .campaign-form-stage {
    grid-area: panel;
    justify-self: end;
    inline-size: min(100%, 31.625rem);
    margin-inline: 0;
    align-self: center;
  }
  .campaign-second-attempt .campaign-form-stage {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: clamp(21rem, calc(var(--campaign-wheel-size) * 0.77), 27rem);
  }
  .scratch-instructions .campaign-skip {
    margin-top: 0.5rem;
    justify-content: start;
    padding-inline: 0;
  }
  .campaign-page-root[data-backdrop='photo'] .campaign-form-stage {
    padding: clamp(1.5rem, 2.85cqw, 2.5rem);
    box-shadow:
      inset 0 0 0 1px var(--cmp-panel-border),
      0 20px 52px -32px rgb(12 24 20 / 30%);
  }
  .campaign-headline {
    margin-block-end: 1.5rem;
    font-size: clamp(2.25rem, 3.7cqw, 3.3rem);
    line-height: 1.04;
  }
  .campaign-multifield .campaign-headline {
    margin-block-end: clamp(2rem, 2.65cqw, 2.375rem);
  }
  .campaign-headline--long {
    font-size: 2.25rem;
    line-height: 1.08;
  }
}
/* Use the available width on landscape tablets and phones. The simulated
   portrait phone in the editor retains its own proportions. */
@media (orientation: landscape) {
  @container campaign-page (34rem <= width < 56rem) {
    .campaign-live[data-backdrop='photo']::before {
      --wash: linear-gradient(105deg, var(--texture), var(--paper) 72%);
    }
    .campaign-live .campaign-participation {
      grid-template: 'wheel panel' auto / minmax(0, 1fr) minmax(0, 1.06fr);
      align-items: center;
      gap: clamp(1rem, 3cqw, 1.75rem);
      padding-block: 0.5rem;
      --campaign-wheel-size: 100%;
    }
    .campaign-live .campaign-wheel {
      justify-self: start;
      inline-size: min(100%, var(--campaign-wheel-size));
    }
    .campaign-live .opening-envelope {
      grid-template: 'wheel' auto / minmax(0, 1fr);
    }
    .campaign-live .opening-envelope .campaign-wheel {
      justify-self: center;
      max-inline-size: 27.5rem;
    }
    .campaign-live .campaign-participation:not(.opening-envelope) .campaign-form-stage {
      display: block;
      grid-area: panel;
      justify-self: end;
      inline-size: min(100%, 28rem);
      margin-inline: 0;
    }
    .campaign-live .campaign-caption {
      text-align: start;
    }
    .campaign-live .campaign-headline {
      min-height: auto;
      margin-block-end: 0.75rem;
      font-size: clamp(1.5rem, 4.2cqw, 2.25rem);
      line-height: 1.1;
    }
    .campaign-live .campaign-first-action {
      text-align: start;
    }
  }
}
@media (orientation: landscape) and (max-height: 32rem) {
  @container campaign-page (min-width: 34rem) {
    .campaign-live .campaign-header-inner {
      min-block-size: 3rem;
    }
    .campaign-live .campaign-participation {
      padding-block: 0.5rem;
      --campaign-wheel-size: max(12rem, calc(var(--stage-height) - 4.25rem));
    }
    .campaign-live .campaign-headline {
      font-size: var(--text-title);
      margin-block-end: 0.75rem;
    }
  }
  @container campaign-page (34rem <= width < 40rem) {
    .campaign-live .campaign-participation {
      padding-inline: 1rem;
    }
  }
}
</style>
