<script setup lang="ts">
import { Ban, CalendarDays, CheckCircle2, Clock, Ticket } from '@lucide/vue'
import CertificateTerms from '~/components/admin/CertificateTerms.vue'
import UiButton from '~/components/ui/UiButton.vue'
import QrCodeSvg from '~/components/ui/QrCodeSvg.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import { REDEMPTION_NOTES } from '~~/shared/constants/domain'
import type { RedeemLookupItem } from '~/utils/redeem'
import { formatPrizeHeading } from '~~/shared/constants/presets'
import { eventDayLabel } from '~~/shared/domain/invite'
import { typo } from '~~/shared/domain/typography'

const props = defineProps<{
  item: RedeemLookupItem
  /** A newer search is running: the card is from the previous query and cannot be acted on. */
  stale?: boolean
  showLeadLink?: boolean
  /** The page with the clinic's review links, once there is one to show. */
  afterVisitUrl?: string
  /** Redeems the certificate; resolves to an error message, or null once it is redeemed. */
  redeem: (item: RedeemLookupItem, note: string) => Promise<string | null>
}>()

/** An event has guests who arrive, a gift is something they use. */
const words = computed(() =>
  props.item.event
    ? {
        ready: 'Есть в списке',
        done: 'Приход отмечен',
        action: 'Отметить приход',
        undo: 'Снять отметку сможет администратор.',
        confirm: 'Подтвердить приход',
      }
    : {
        ready: 'Можно погасить',
        done: 'Погашен',
        action: 'Погасить подарок',
        undo: 'Отменить погашение сможет администратор.',
        confirm: 'Подтвердить погашение',
      }
)

const uid = useId()
const headingId = `redeem-card-${uid}`
const promptId = `redeem-confirm-${uid}`

const confirming = ref(false)
const note = ref('')
const pending = ref(false)
const error = ref<string | null>(null)

const root = ref<HTMLElement | null>(null)
const heading = ref<HTMLElement | null>(null)
const trigger = ref<{ $el: HTMLElement } | null>(null)
const confirmGroup = ref<HTMLElement | null>(null)

/** The answer reception needs first. One band says it once: colour, icon and words. */
const verdict = computed(() => {
  const { status, expiresAtMsk, redeemedAtMsk, redeemedBy, redemptionNote, voidReason } = props.item
  switch (status) {
    case 'ISSUED':
      return {
        tone: 'success',
        icon: Ticket,
        title: words.value.ready,
        detail: 'до ' + expiresAtMsk,
      }
    case 'REDEEMED':
      return {
        tone: 'neutral',
        icon: CheckCircle2,
        title: words.value.done,
        detail: [
          redeemedAtMsk ?? 'только что',
          redeemedBy?.replaceAll(' ', '\u00a0'),
          redemptionNote,
        ]
          .filter(Boolean)
          .join(' · '),
      }
    case 'EXPIRED':
      return {
        tone: 'warning',
        icon: Clock,
        title: 'Срок истёк ' + expiresAtMsk.slice(0, 10),
        detail: 'Продлить может администратор',
      }
    default:
      return { tone: 'danger', icon: Ban, title: 'Аннулирован', detail: voidReason ?? '' }
  }
})
const tones: Record<string, string> = {
  success: 'bg-status-success-bg text-status-success',
  neutral: 'bg-surface-elevated text-ink',
  warning: 'bg-status-warning-bg text-status-warning',
  danger: 'bg-status-danger-bg text-status-danger',
}
const canRedeem = computed(() => props.item.status === 'ISSUED')
/** Redeemed from this very card: the mark draws itself, and only then. */
const justRedeemed = ref(false)

/**
 * After the outcome, focus lands on the card's heading, but only if it was still in the card (or
 * lost to <body>): a receptionist already typing the next code keeps the search field.
 */
function focusHeadingIfFree() {
  const active = document.activeElement
  if (!active || active === document.body || root.value?.contains(active)) heading.value?.focus()
}

defineExpose({ focusHeadingIfFree })

async function startConfirm() {
  error.value = null
  note.value = ''
  confirming.value = true
  await nextTick()
  confirmGroup.value?.focus()
}

async function cancelConfirm() {
  if (pending.value) return
  confirming.value = false
  await nextTick()
  trigger.value?.$el.focus()
}

async function confirm() {
  if (pending.value || props.stale) return
  pending.value = true
  error.value = null
  try {
    error.value = await props.redeem(props.item, note.value.trim())
  } finally {
    pending.value = false
  }
  if (!error.value || props.item.status !== 'ISSUED') {
    justRedeemed.value = !error.value
    confirming.value = false
    await nextTick()
    focusHeadingIfFree()
  }
}

// A certificate redeemed elsewhere while the prompt is open: the prompt has nothing to confirm.
watch(
  () => props.item.status,
  (next) => {
    if (next !== 'ISSUED' && confirming.value && !pending.value) {
      confirming.value = false
      void nextTick(focusHeadingIfFree)
    }
  }
)
</script>

<template>
  <article
    ref="root"
    class="ui-panel overflow-hidden p-0 wrap-anywhere sm:p-0"
    :class="{ 'opacity-60': stale }"
    :aria-busy="stale || undefined"
    :aria-labelledby="headingId"
  >
    <p
      role="status"
      class="flex items-start gap-2.5 px-4 py-3 text-body sm:px-5"
      :class="tones[verdict.tone]"
    >
      <component
        :is="verdict.icon"
        aria-hidden="true"
        class="mt-0.5 size-5 shrink-0"
        :class="{ 'animate-reme-mark': justRedeemed }"
      />
      <span class="flex flex-wrap items-baseline gap-x-2 tabular-nums">
        <strong class="font-semibold">{{ typo(verdict.title) }}</strong>
        <span v-if="verdict.detail" class="text-data">{{ typo(verdict.detail) }}</span>
      </span>
    </p>

    <div class="grid gap-x-8 gap-y-4 px-4 py-4 sm:grid-cols-[1.35fr_1fr] sm:px-5 sm:py-5">
      <div class="min-w-0">
        <h3
          :id="headingId"
          ref="heading"
          tabindex="-1"
          class="scroll-mt-20 rounded-sm text-section sm:text-[1.25rem]/7 font-semibold text-pretty text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {{ typo(formatPrizeHeading(item.prizeNominal, item.prizeTitle)) }}
        </h3>
        <p v-if="item.event" class="mt-1.5 flex gap-2 text-data font-medium text-pretty text-ink">
          <CalendarDays class="mt-px size-4.5 shrink-0 text-ink-secondary" aria-hidden="true" />
          {{ typo(eventDayLabel(item.event) + ' · ' + item.event.place) }}
        </p>
        <p class="mt-1 text-label text-pretty text-ink-secondary">{{ item.campaignName }}</p>
        <CertificateTerms v-if="canRedeem" class="mt-3 text-data" :item="item" hide-expiry />
      </div>
      <!-- What the guest says at the desk: compare it with these two lines. -->
      <dl class="min-w-0 space-y-3 text-data max-sm:border-t max-sm:border-border max-sm:pt-4">
        <div>
          <dt class="text-label text-ink-secondary">Гость</dt>
          <dd class="mt-0.5 font-medium text-ink">
            <span v-if="item.customerName" class="block text-pretty">{{ item.customerName }}</span>
            <span class="block tabular-nums">{{ item.phoneFormatted }}</span>
          </dd>
        </div>
        <div>
          <dt class="text-label text-ink-secondary">
            {{ item.codeMode === 'STATIC' ? 'Общий код' : 'Индивидуальный код' }}
          </dt>
          <dd class="mt-0.5 font-mono font-medium text-ink tabular-nums">{{ item.code }}</dd>
        </div>
        <div v-if="item.staffNote">
          <dt class="text-label text-ink-secondary">Заметка клиники</dt>
          <dd class="mt-0.5 text-pretty text-ink">{{ item.staffNote }}</dd>
        </div>
      </dl>
    </div>

    <p
      v-if="error"
      role="alert"
      class="mx-4 mb-4 text-body font-medium text-pretty text-status-danger sm:mx-5"
    >
      {{ error }}
    </p>

    <!-- The guest is still at the desk: the page opens on her own phone. -->
    <div
      v-if="justRedeemed && item.status === 'REDEEMED' && afterVisitUrl && !item.event"
      class="flex items-center gap-3 border-t border-border px-4 py-2 sm:px-5"
    >
      <QrCodeSvg
        :seed="afterVisitUrl"
        label="QR-код страницы с отзывами"
        class="-ms-2.5 size-28! shrink-0 sm:size-32!"
      />
      <div class="min-w-0">
        <p class="text-body font-semibold text-ink">Отзыв о визите</p>
        <p class="mt-1 text-data text-pretty text-ink-secondary">
          Гость наводит камеру телефона и выбирает, где написать.
        </p>
      </div>
    </div>

    <!-- Two steps in place of a dialog: the card already shows everything the dialog repeated. -->
    <div
      v-if="confirming && item.status === 'ISSUED'"
      ref="confirmGroup"
      role="group"
      tabindex="-1"
      :aria-labelledby="promptId"
      class="border-t border-border bg-canvas px-4 py-4 focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus sm:px-5"
      @keydown.esc.stop="cancelConfirm"
    >
      <p :id="promptId" class="text-body font-semibold text-ink">
        {{ item.event ? words.action : `Погасить ${item.prizeNominal}` }} по коду
        <span class="font-mono tabular-nums">{{
          item.code.length > 4 ? '…' + item.code.slice(-4) : item.code
        }}</span>?
      </p>
      <p class="mt-1 text-label text-pretty text-ink-secondary">
        {{ words.undo }}
      </p>
      <UiSelect
        v-model="note"
        class="mt-3 max-w-sm"
        label="Заметка для коллег"
        :options="[
          { value: '', label: 'Без отметки' },
          ...REDEMPTION_NOTES.map((value) => ({ value, label: value })),
        ]"
        :disabled="pending"
      />
      <div class="mt-4 flex flex-wrap items-center gap-2">
        <UiButton variant="primary" :loading="pending" :disabled="stale" @click="confirm">
          {{ words.confirm }}
        </UiButton>
        <UiButton variant="ghost" :disabled="pending" @click="cancelConfirm"> Отмена </UiButton>
      </div>
    </div>

    <div
      v-else-if="canRedeem || showLeadLink"
      class="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3 sm:px-5"
    >
      <UiButton
        v-if="canRedeem"
        ref="trigger"
        variant="primary"
        class="max-sm:w-full sm:min-w-56"
        :disabled="stale"
        @click="startConfirm"
      >
        {{ words.action }}
      </UiButton>
      <!-- Alone it is a text link: its padding pulls back so the words line up with the card's. -->
      <UiButton
        v-if="showLeadLink"
        variant="ghost"
        :to="`/admin/leads/${item.leadOpaqueId}`"
        :class="canRedeem ? 'max-sm:w-full' : '-ms-3 dense:-ms-3.5'"
      >
        Карточка заявки
      </UiButton>
    </div>
  </article>
</template>
