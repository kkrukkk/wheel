<script setup lang="ts">
import { AlertTriangle, CheckCircle2, Clock } from '@lucide/vue'
import CertificateTerms from '~/components/admin/CertificateTerms.vue'
import UiBadge from '~/components/ui/UiBadge.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import { REDEMPTION_NOTES } from '~~/shared/constants/domain'
import type { RedeemLookupItem } from '~/utils/redeem'
import { formatPrizeHeading } from '~~/shared/constants/presets'
import { formatEntitlementStatusRu } from '~~/shared/domain/entitlement-state'

const props = withDefaults(
  defineProps<{
    item: RedeemLookupItem
    /** A past certificate in the collapsed list: what happened to it, without the checklist. */
    compact?: boolean
    /** The redeem button is the screen's one primary only when a single certificate can be given. */
    primary?: boolean
    /** A newer search is running: the card is from the previous query and cannot be acted on. */
    stale?: boolean
    showLeadLink?: boolean
    /** Redeems the certificate; resolves to an error message, or null once it is redeemed. */
    redeem?: (item: RedeemLookupItem, note: string) => Promise<string | null>
  }>(),
  {
    compact: false,
    primary: true,
    stale: false,
    showLeadLink: false,
    redeem: undefined,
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

const status = computed(() =>
  formatEntitlementStatusRu(props.item.status, {
    redeemedLabel: 'Погашен',
    expiredLabel: 'Истёк срок',
  })
)
const canRedeem = computed(() => props.item.status === 'ISSUED' && Boolean(props.redeem))

/**
 * After the outcome, focus lands on the card's heading, but only if it was still in the card (or
 * lost to <body>): a receptionist already typing the next code keeps the search field.
 */
function focusHeadingIfFree() {
  const active = document.activeElement
  if (!active || active === document.body || root.value?.contains(active)) heading.value?.focus()
}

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
  if (!props.redeem || pending.value || props.stale) return
  pending.value = true
  error.value = null
  try {
    error.value = await props.redeem(props.item, note.value.trim())
  } finally {
    pending.value = false
  }
  if (!error.value || props.item.status !== 'ISSUED') {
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
    class="ui-panel relative isolate overflow-hidden wrap-anywhere"
    :class="[
      item.status === 'REDEEMED' && !compact ? 'border-status-success-border' : 'border-border',
      stale ? 'opacity-60' : '',
    ]"
    :aria-busy="stale || undefined"
    :aria-labelledby="headingId"
  >
    <div class="flex flex-wrap items-start justify-between gap-2">
      <h3
        :id="headingId"
        ref="heading"
        tabindex="-1"
        class="min-w-0 flex-auto basis-1/2 scroll-mt-20 rounded-sm font-semibold text-pretty text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        :class="compact ? 'text-body' : 'text-section'"
      >
        {{ formatPrizeHeading(item.prizeNominal, item.prizeTitle) }}
      </h3>
      <UiBadge :tone="status.tone" :size="compact ? 'sm' : 'md'">{{ status.label }}</UiBadge>
    </div>
    <p class="mt-3 text-data font-semibold">
      {{ item.codeMode === 'STATIC' ? 'Общий код' : 'Индивидуальный код' }} ·
      <span class="font-mono tabular-nums">{{ item.code }}</span>
    </p>
    <p class="mt-1 text-label text-pretty text-ink-secondary">{{ item.campaignName }}</p>

    <!-- Name and phone on their own lines: a long three-part name never splits the phone. -->
    <p class="text-ink" :class="compact ? 'mt-1 text-label' : 'mt-3 text-data'">
      <span v-if="item.customerName" class="block font-medium text-pretty wrap-anywhere">{{
        item.customerName
      }}</span>
      <span class="block font-medium text-ink tabular-nums">{{ item.phoneFormatted }}</span>
    </p>

    <!-- What the administrator checks before pressing the button. -->
    <div v-if="!compact" class="mt-2 space-y-2 text-data text-ink-secondary">
      <CertificateTerms :item="item" />
      <p v-if="item.staffNote" class="text-pretty text-ink">
        Заметка клиники: {{ item.staffNote }}
      </p>
    </div>

    <!-- The outcome in words, in place: status is colour, icon and a Russian word. -->
    <p
      role="status"
      class="flex items-start gap-1.5"
      :class="[
        item.status === 'ISSUED' ? 'sr-only' : '',
        compact ? 'mt-2 text-label' : 'mt-4 text-body font-medium',
        item.status === 'REDEEMED'
          ? compact
            ? 'text-ink-secondary'
            : 'text-status-success'
          : item.status === 'EXPIRED'
            ? 'text-status-warning'
            : 'text-status-danger',
      ]"
    >
      <template v-if="item.status === 'REDEEMED'">
        <CheckCircle2
          aria-hidden="true"
          class="mt-0.5 shrink-0"
          :class="compact ? 'size-3.5' : 'animate-reme-mark size-4'"
        />
        <span class="tabular-nums">
          Погашен {{ item.redeemedAtMsk ?? 'только что' }}
          <template v-if="item.redeemedBy"> ({{ item.redeemedBy }})</template>
          <template v-if="compact && item.redemptionNote"> · «{{ item.redemptionNote }}»</template>
        </span>
      </template>
      <template v-else-if="item.status === 'EXPIRED'">
        <Clock
          aria-hidden="true"
          class="mt-0.5 shrink-0"
          :class="compact ? 'size-3.5' : 'size-4'"
        />
        <span class="tabular-nums">
          Срок истёк {{ item.expiresAtMsk }}.
          {{ compact ? 'Продлить может администратор.' : 'Погасить нельзя.' }}
        </span>
      </template>
      <template v-else-if="item.status === 'VOIDED'">
        <AlertTriangle
          aria-hidden="true"
          class="mt-0.5 shrink-0"
          :class="compact ? 'size-3.5' : 'size-4'"
        />
        <span>Аннулирован{{ item.voidReason ? `: ${item.voidReason}` : '' }}</span>
      </template>
    </p>

    <p v-if="error" role="alert" class="mt-4 text-body font-medium text-pretty text-status-danger">
      {{ error }}
    </p>

    <!-- Two steps in place of a dialog: the card already shows everything the dialog repeated. -->
    <div
      v-if="confirming && item.status === 'ISSUED'"
      ref="confirmGroup"
      role="group"
      tabindex="-1"
      :aria-labelledby="promptId"
      class="mt-4 border-t border-border pt-4 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
      @keydown.esc.stop="cancelConfirm"
    >
      <p :id="promptId" class="text-body font-semibold text-ink">
        Погасить {{ item.prizeNominal }} по коду
        <span class="font-mono tabular-nums">{{
          item.code.length > 4 ? '…' + item.code.slice(-4) : item.code
        }}</span>?
      </p>
      <p class="mt-1 text-label text-pretty text-ink-secondary">
        Отменить погашение сможет администратор.
      </p>
      <UiSelect
        v-model="note"
        class="mt-3"
        label="Заметка для коллег"
        :options="[
          { value: '', label: 'Без отметки' },
          ...REDEMPTION_NOTES.map((value) => ({ value, label: value })),
        ]"
        :disabled="pending"
      />
      <div class="mt-4 flex flex-wrap items-center gap-2">
        <UiButton variant="primary" :loading="pending" :disabled="stale" @click="confirm">
          Подтвердить погашение
        </UiButton>
        <UiButton variant="ghost" :disabled="pending" @click="cancelConfirm"> Отмена </UiButton>
      </div>
    </div>

    <div
      v-else-if="canRedeem || showLeadLink"
      class="flex flex-wrap items-center gap-2"
      :class="compact ? 'mt-1' : 'mt-4'"
    >
      <UiButton
        v-if="canRedeem"
        ref="trigger"
        :variant="primary ? 'primary' : 'secondary'"
        class="max-sm:w-full"
        :disabled="stale"
        @click="startConfirm"
      >
        Погасить подарок
      </UiButton>
      <!-- Alone it is a text link: its padding pulls back so the words line up with the card's. -->
      <UiButton
        v-if="showLeadLink"
        variant="ghost"
        :to="`/admin/leads/${item.leadOpaqueId}`"
        :class="compact || !canRedeem ? '-ms-3 dense:-ms-3.5' : 'max-sm:w-full'"
      >
        Карточка заявки
      </UiButton>
    </div>
  </article>
</template>
