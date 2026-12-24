<script setup lang="ts">
import { CalendarDays } from '@lucide/vue'
import { botLabels, guestBotChannels, type BotChannel } from '~~/shared/domain/gift-delivery'
import CampaignBrand from './CampaignBrand.vue'
import CampaignConditions from './CampaignConditions.vue'
import CampaignContactForm from './CampaignContactForm.vue'
import CampaignMessage from './CampaignMessage.vue'
import CampaignQuiz from './CampaignQuiz.vue'
import CertificateCard from './CertificateCard.vue'
import GiftFace from './GiftFace.vue'
import GiftRibbon from './GiftRibbon.vue'
import PrizeChoice from './PrizeChoice.vue'
import UiSkeleton from '~/components/ui/UiSkeleton.vue'
import WheelStage from '~/components/wheel/WheelStage.vue'
import {
  useCampaignDraw,
  type SpinSubmitPayload,
  type SpinSubmitResult,
} from '~/composables/useCampaignDraw'
import type { previewDraw as previewResult } from '~/utils/campaignPreview'
import { campaignTheme } from '~/utils/campaignTheme'
import type {
  CampaignViewModel,
  EntitlementStatus,
  PublicScreenState,
} from '~~/shared/constants/presets'
import { mechanicLabels, revealLabels } from '~~/shared/domain/mechanic'
import { prizeLimits } from '~~/shared/domain/public-terms'
import { typo } from '~~/shared/domain/typography'
import type { HeldPrize, EntitlementViewDTO, PublicEvent } from '~~/shared/schemas/public'

// A wheel visit does not need the paper artwork, canvas or scratch interaction.
const GiftReveal = defineAsyncComponent(() => import('./GiftReveal.vue'))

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
      companyWebsite?: string,
      answers?: string[]
    ) => Promise<HeldPrize | null>
    checkResult?: () => Promise<boolean>
    giftLink?: (channel: BotChannel, prize: HeldPrize) => Promise<string>
    onSubmitSpin?: (payload: SpinSubmitPayload) => Promise<SpinSubmitResult>

    previewDraw?: typeof previewResult
    selectedSectorId?: string | null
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
  stageExitMs,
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
} = useCampaignDraw(props, contactOpen, emit)

const onWheel = computed(() => props.campaign.mechanic === 'wheel')
/** Nothing to draw: the page is the ticket from the start, and only its stub changes. */
const invite = computed(() => props.campaign.mechanic === 'invite')
const secondAttempt = computed(() => localSpinning.value && !!held.value)
/** What the page is about: the draw or the questions, two gifts to compare, one on its ticket. */
const step = computed(() => {
  if (comparing.value) return 'compare'
  if (!offer.value && !invite.value) return quiz.value ? 'ask' : 'draw'
  return 'ticket'
})
const gift = computed(() => {
  if (invite.value) return visibleSectors.value[0]
  return step.value === 'ticket' || (secondAttempt.value && onWheel.value)
    ? heldSector.value
    : undefined
})

const drawingLabel = computed(() => {
  if (landedSectorId.value) return 'Ваш подарок!'
  return localSpinning.value ? revealLabels[props.campaign.mechanic] : 'Выбираем подарок…'
})
const unsealing = computed(() => localSpinning.value && props.campaign.mechanic === 'envelope')
/** The guest rubs the card: the words turn into the rule of the game, the form waits. */
const scratching = computed(() => localSpinning.value && props.campaign.mechanic === 'scratch')
/** Three alike are open: the words name the moment, and there is nothing left to press. */
const found = ref(false)
const openAll = useTemplateRef<HTMLButtonElement>('openAll')
watch(
  scratching,
  (now) => {
    found.value = false
    // The pressed button has gone: keep the keyboard on the page.
    if (now && document.activeElement === document.body)
      openAll.value?.focus({ preventScroll: true })
  },
  { flush: 'post' }
)

const introCta = useTemplateRef<HTMLButtonElement>('introCta')
/** A tap on the letter or on the card. Before the form is filled in it leads to the phone. */
function startGift() {
  if (isLocked.value || held.value) return
  if (intro.value && wheelOpensPage()) {
    void reserve('draw')
    // What was pressed goes away or falls asleep once the draw starts: keep the keyboard's place.
    void nextTick(() => introCta.value?.focus({ preventScroll: true }))
  } else contactForm.value?.startFromStage()
}

const respinLabel = computed(
  () =>
    ({
      wheel: 'Крутить ещё раз',
      envelope: 'Открыть второй конверт',
      scratch: 'Взять ещё одну карту',
      quiz: '',
      invite: '',
    })[props.campaign.mechanic]
)
const showCountdown = computed(
  () =>
    !held.value &&
    props.campaign.showCountdown &&
    props.screenState === 'wheel' &&
    !!props.campaign.countdownLabel
)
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
const heading = computed(() => {
  if (scratching.value) return 'Найдите три одинаковых'
  return comparing.value ? 'Выберите подарок' : typo(props.campaign.headline)
})
const message = computed(() => {
  const { campaign } = props
  const event = !!campaign.event
  switch (props.screenState) {
    case 'prestart':
      return {
        title:
          campaign.startsAtLabel === 'Открыта'
            ? 'Акция скоро начнётся'
            : 'Акция начнётся ' + campaign.startsAtLabel,
        description: 'Начало в 00:00 по Москве. Записаться в клинику можно уже сейчас.',
      }
    case 'paused':
      return {
        title: 'Акция на паузе',
        description: 'Загляните чуть позже. Выданные сертификаты продолжают действовать.',
      }
    case 'exhausted':
      return {
        title: event ? 'Места закончились' : 'Все подарки разобрали',
        description: event
          ? 'Если приглашение уже у вас, ждём вас.'
          : 'Выданные сертификаты продолжают действовать до указанной на них даты.',
      }
    case 'ended':
      return {
        title: campaign.customEndedHeadline || (event ? 'Запись закрыта' : 'Акция завершена'),
        description:
          campaign.customEndedDescription ||
          (event
            ? 'Если вы получили приглашение, дата и место указаны на нём.'
            : 'Если вы получили сертификат, им можно воспользоваться до указанной на нём даты.'),
      }
    case 'already-participated':
      if (event)
        return {
          title: 'Вы уже в списке',
          description:
            'По этому номеру приглашение уже получили. На входе назовите номер администратору.',
        }
      return {
        title: 'Повторное участие недоступно',
        description: botMode.value
          ? 'Подарок уже получен. Найдите сертификат в чате или спросите у администратора клиники.'
          : 'По этому номеру подарок уже получали. Если сертификат ещё действует, назовите номер администратору клиники.',
      }
    case 'maintenance':
      return {
        title: 'Страница временно недоступна',
        description: 'Идёт плановое обновление. Записаться в клинику можно онлайн или по телефону.',
      }
    default:
      return null
  }
})

defineExpose({
  testActive: computed(() => isLocked.value || !!held.value),
  triggerTestSpin: runPreviewTestSpin,
})
</script>

<template>
  <div
    ref="rootRef"
    v-bind="campaignTheme(campaign)"
    class="campaign-page-root antialiased"
    :class="[
      {
        'campaign-embedded': embedded,
        'campaign-arriving': mode === 'standalone' && !spinRequested && !held,
      },
      mode === 'standalone' && !embedded ? 'min-h-dvh' : 'min-h-full',
    ]"
  >
    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

    <!-- One header on every step: the logo keeps its place when the date goes away. -->
    <header v-if="showCountdown || (!embedded && campaign.showLogo)" class="campaign-header">
      <CampaignBrand
        v-if="campaign.showLogo && !embedded"
        :campaign="campaign"
        class="campaign-brand"
      />
      <p v-if="showCountdown" class="campaign-date text-end text-balance tabular-nums">
        <CalendarDays aria-hidden="true" />
        <span class="sr-only">Срок акции:</span>
        <span>{{ campaign.countdownLabel }}</span>
      </p>
    </header>

    <!-- Same frame and grid areas as the live page, so the swap does not move anything. -->
    <component
      :is="contentTag"
      v-if="screenState === 'loading'"
      class="campaign-stage"
      :class="{ 'campaign-spin-first': wheelFirst }"
      aria-busy="true"
      aria-label="Загрузка акции"
    >
      <div v-if="loadingVariant === 'result' || invite || quiz" class="ticket-layout">
        <p
          v-if="invite || (quiz && loadingVariant !== 'result')"
          aria-hidden="true"
          class="reme-display campaign-headline ticket-title"
          :class="{ 'campaign-headline--long': isLongHeadline }"
        >
          {{ typo(campaign.headline) }}
        </p>
        <div class="campaign-ticket">
          <div class="gift-face campaign-paper">
            <UiSkeleton height-class="h-5" width-class="w-40" />
            <UiSkeleton class="my-3" height-class="h-20" width-class="w-4/5" />
            <UiSkeleton height-class="h-5" width-class="w-3/4" />
          </div>
          <div class="ticket-actions campaign-deep">
            <UiSkeleton height-class="h-5" width-class="w-40" />
            <UiSkeleton
              class="mt-2 mb-4"
              height-class="h-(--cmp-control-height)"
              rounded-class="rounded-card"
            />
            <UiSkeleton height-class="h-(--cmp-control-height)" rounded-class="rounded-card" />
          </div>
        </div>
      </div>
      <div
        v-else
        class="campaign-participation"
        :class="{ 'campaign-intro': intro, 'campaign-single': enabledFormFields.length === 1 }"
        :data-stage="campaign.mechanic"
      >
        <div class="campaign-form-stage">
          <!-- The headline is already known: set it as text, so its line count matches. -->
          <p
            aria-hidden="true"
            class="reme-display campaign-headline"
            :class="{ 'campaign-headline--long': isLongHeadline }"
          >
            {{ typo(campaign.headline) }}
          </p>
          <div class="campaign-actions">
            <div
              v-if="intro"
              class="campaign-first-action"
              :class="{ 'campaign-bot-intro': botMode }"
            >
              <UiSkeleton height-class="h-(--cmp-control-height)" rounded-class="rounded-card" />
              <p class="campaign-hint">{{ typo(introHint) }}</p>
            </div>
            <div v-if="!intro || !botMode" :class="{ 'campaign-contact--later': intro }">
              <div class="grid gap-2">
                <UiSkeleton
                  v-for="field in enabledFormFields"
                  :key="field.id"
                  height-class="h-(--cmp-control-height)"
                  rounded-class="rounded-card"
                />
              </div>
              <div class="flex h-12 items-center">
                <UiSkeleton height-class="h-4" width-class="w-56" />
              </div>
              <UiSkeleton height-class="h-(--cmp-control-height)" rounded-class="rounded-card" />
            </div>
          </div>
        </div>
        <div class="campaign-wheel">
          <div class="campaign-paper-frame" :data-mechanic="campaign.mechanic">
            <UiSkeleton
              :height-class="
                campaign.mechanic === 'envelope' ? 'aspect-[540/340]' : 'aspect-square'
              "
              :rounded-class="onWheel ? 'rounded-full' : 'rounded-card'"
            />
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
        <button type="button" class="campaign-text-link" @click="retryWithAnotherPhone">
          Ввести другой номер
        </button>
      </template>
    </CampaignMessage>

    <component :is="contentTag" v-else-if="isResultActive" class="campaign-stage">
      <CertificateCard
        v-if="entitlement || (certificateCode && effectiveWonSector)"
        :key="entitlement?.id ?? certificateCode + (effectiveWonSector?.id ?? '')"
        :campaign="campaign"
        :sector="effectiveWonSector"
        :code="certificateCode ?? ''"
        :entitlement="entitlement"
        :entitlement-status="resultStatus"
        :cookies-blocked="cookiesBlocked"
        :embedded="embedded"
        :arrival="arrival"
        :heading-tag="headingTag"
        :page-title="invite ? campaign.headline : undefined"
        @metric="emit('metric', $event)"
        @sqns-click="emit('sqnsClick')"
      />
      <div v-else class="campaign-message">
        <component :is="headingTag" class="reme-display campaign-headline">
          Добавьте подарок для предпросмотра сертификата
        </component>
      </div>
    </component>

    <component
      :is="contentTag"
      v-else
      class="campaign-stage"
      :class="{ 'campaign-spin-first': wheelFirst }"
    >
      <div
        :style="stageLeaving ? { '--leave': stageExitMs + 'ms' } : undefined"
        :data-stage="campaign.mechanic"
        :class="[
          { compare: 'choice-layout', ticket: 'ticket-layout', ask: 'ticket-layout' }[
            step as string
          ] ?? 'campaign-participation',
          {
            'campaign-leaving': stageLeaving,
            'opening-envelope': unsealing,
            'campaign-single': enabledFormFields.length === 1,
            'campaign-again': secondAttempt && onWheel,
            'campaign-scratching': scratching,
            'campaign-intro': step === 'draw' && (intro || scratching),
          },
        ]"
      >
        <component
          :is="headingTag"
          v-if="invite || step === 'ask'"
          tabindex="-1"
          class="reme-display campaign-headline ticket-title"
          :class="{ 'campaign-headline--long': isLongHeadline }"
        >
          {{ typo(campaign.headline) }}
        </component>
        <CampaignQuiz
          v-if="step === 'ask' && campaign.quiz"
          :key="`${campaign.revision}-${campaign.quiz.length}`"
          :questions="campaign.quiz"
          :answers="answers"
          :heading-tag="headingTag === 'h1' ? 'h2' : 'h3'"
          :hint="introHint"
          :busy="isLocked"
          :error="formError"
          @answer="answerQuiz"
        />
        <section
          v-else
          data-contact-form
          :class="
            { compare: 'prize-comparison', ticket: 'campaign-ticket ticket-tied' }[
              step as string
            ] ?? 'campaign-form-stage'
          "
          :data-arrival="step === 'ticket' ? arrival : undefined"
          :inert="unsealing || undefined"
          aria-labelledby="campaign-contact-heading"
        >
          <GiftFace
            v-if="gift"
            :paper="step === 'ticket'"
            :prize="gift"
            :event="campaign.event"
            :heading-tag="invite ? (headingTag === 'h1' ? 'h2' : 'h3') : headingTag"
            :title="
              invite
                ? gift.resultHeadlineOverride || campaign.resultHeadline
                : secondAttempt
                  ? 'Первый подарок сохранён'
                  : quiz
                    ? 'Подобрали для вас'
                    : 'Ваш подарок'
            "
            :next-title="
              step === 'ticket' && !invite
                ? gift.resultHeadlineOverride || campaign.resultHeadline
                : undefined
            "
          />
          <component
            :is="headingTag"
            v-else
            id="campaign-contact-heading"
            tabindex="-1"
            class="reme-display campaign-headline"
            :class="{ 'campaign-headline--long': isLongHeadline && step === 'draw' }"
          >
            {{ heading }}
          </component>
          <GiftRibbon v-if="step === 'ticket'" />
          <PrizeChoice
            v-if="comparing"
            v-model="selectedId"
            :prizes="choices"
            :disabled="isLocked"
          />
          <div
            class="campaign-actions"
            :class="{ 'ticket-actions campaign-deep': step === 'ticket' }"
            :aria-busy="localSubmitting || undefined"
          >
            <div v-if="scratching" class="campaign-first-action campaign-playing">
              <p class="campaign-hint">
                {{
                  typo(
                    (held ? 'Первый подарок сохранён. ' : '') +
                      'Стирайте поля или открывайте их нажатием.'
                  )
                }}
              </p>
              <button
                ref="openAll"
                :disabled="found"
                type="button"
                class="campaign-cta campaign-quiet"
                @click="giftStageRef?.openAll()"
              >
                {{ found ? 'Подарок найден!' : 'Открыть всё сразу' }}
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
                class="campaign-cta"
                :aria-disabled="isLocked || undefined"
                :aria-busy="isLocked || undefined"
                @click="reserve('draw')"
              >
                {{ isLocked ? drawingLabel : typo(campaign.ctaLabel) }}
              </button>
              <p class="campaign-hint">{{ typo(introHint) }}</p>
              <p v-if="formError" role="alert" class="campaign-error">{{ formError }}</p>
            </div>
            <!-- Both buttons stay mounted through the second attempt, so the pressed one keeps focus. -->
            <div v-else-if="choiceOpen" class="campaign-choice grid gap-2.5">
              <button
                type="button"
                class="campaign-cta"
                :disabled="!selection || isLocked"
                @click="acceptGift"
              >
                {{
                  localSubmitting && !respinning
                    ? 'Сохраняем…'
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
                class="campaign-cta campaign-quiet"
                :aria-disabled="isLocked || undefined"
                :aria-busy="(isLocked && respinning) || undefined"
                @click="reserve('respin')"
              >
                {{ isLocked && respinning ? drawingLabel : respinLabel }}
              </button>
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
              :drawing-label="drawingLabel"
              :preview="mode === 'preview'"
              :claim="invite || !!held || (wheelFirst && !intro)"
              :form-error="formError"
              @link-failure="showFailure"
              @clear-error="formError = null"
              @announce="announcement = $event"
              @metric="(event, kind) => emit('metric', event, kind)"
              @test-spin="submitPreview"
              @submit-spin="handleFormSubmit"
            />
            <p v-if="choiceOpen && formError" role="alert" class="campaign-error">
              {{ formError }}
            </p>
          </div>
        </section>

        <section
          v-if="!invite && !quiz"
          v-show="step === 'draw'"
          class="campaign-wheel"
          :aria-label="onWheel ? 'Колесо подарков' : mechanicLabels[campaign.mechanic]"
        >
          <ol class="sr-only [font-family:system-ui]">
            <li v-for="sector in visibleSectors" :key="sector.id">
              {{ sector.fullTitle }}.
              {{ sector.isDepleted ? 'Разобран' : prizeLimits(sector).join('. ') }}
            </li>
          </ol>
          <div :key="campaign.revision" ref="wheelRegion" class="relative scroll-mt-10">
            <WheelStage
              v-if="onWheel"
              ref="wheelStageRef"
              :sectors="visibleSectors"
              :preset-id="campaign.presetId"
              :rim-style="campaign.rimStyle"
              :text-mode="campaign.textMode"
              :selected-sector-id="selectedSectorId"
              :landed-sector-id="landedSectorId || (!isLocked && held?.winningSectorId) || null"
            />
            <GiftReveal
              v-else-if="campaign.mechanic === 'envelope' || campaign.mechanic === 'scratch'"
              ref="giftStageRef"
              :mechanic="campaign.mechanic"
              :sectors="visibleSectors"
              :preset="campaign.presetId"
              :held-id="held?.winningSectorId"
              :offer="offer"
              :playing="scratching"
              :locked="isLocked"
              @start="startGift"
              @found="found = true"
            />
          </div>
        </section>
      </div>
    </component>
    <footer
      v-if="screenState === 'wheel' && (campaign.rulesSummaryText || campaign.rulesUrl)"
      class="campaign-footer"
    >
      <CampaignConditions :terms="campaign" />
    </footer>
  </div>
</template>

<style scoped>
/* spin_first: a compact page opens on the wheel and keeps the form for the claim; a wide page,
   where the form stands beside the wheel anyway, starts with the form. */
@container campaign-page (width < 56rem) {
  .campaign-contact--later {
    display: none;
  }
}
@container campaign-page (min-width: 56rem) {
  .campaign-first-action:not(.campaign-bot-intro, .campaign-playing) {
    display: none;
  }
}

/* The words and the game step back together, just before the result takes their place. */
.campaign-leaving {
  pointer-events: none;
  animation: reme-fade-out var(--leave) ease-in both;
}

@media (prefers-reduced-motion: no-preference) {
  /* The gift is named where the headline was. */
  .campaign-form-stage > .gift-face,
  .campaign-form-stage .campaign-choice {
    --reme-rise-distance: 0.75rem;
    animation: reme-rise var(--duration-reveal) var(--ease-out-standard);
  }
  .campaign-form-stage .campaign-choice {
    animation-delay: 60ms;
    animation-fill-mode: backwards;
  }
}
</style>
