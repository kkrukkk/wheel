<script setup lang="ts">
import { ArrowUpRight, Check, Copy, Phone } from '@lucide/vue'
import GiftFace from './GiftFace.vue'
import GiftRibbon from './GiftRibbon.vue'
import CampaignDocumentLink from './CampaignDocumentLink.vue'
import { isSafeHttpUrl } from '~~/shared/domain/sqns'
import { copyTextSafely } from '~/utils/clipboard'
import { clinicPhone } from '~~/shared/constants/clinic'
import { typo } from '~~/shared/domain/typography'
import type {
  CampaignSectorView,
  CampaignViewModel,
  EntitlementStatus,
} from '~~/shared/constants/presets'
import type { EntitlementViewDTO } from '~~/shared/schemas/public'

const contacts = useRuntimeConfig().public
const phone = clinicPhone(contacts.clinicPhone)
const props = withDefaults(
  defineProps<{
    campaign: CampaignViewModel
    sector?: CampaignSectorView
    code: string
    entitlement?: EntitlementViewDTO | null
    entitlementStatus?: EntitlementStatus
    cookiesBlocked?: boolean

    /** A claim keeps the gift on screen. Recovery has no entrance. */
    arrival?: 'draw' | 'claim'
    /** The constructor preview renders the prize one level below its own h1. */
    headingTag?: 'h1' | 'h2'
  }>(),
  {
    entitlement: null,
    sector: undefined,
    entitlementStatus: 'ISSUED',
    cookiesBlocked: false,
    arrival: undefined,
    headingTag: 'h1',
  }
)

const emit = defineEmits<{
  sqnsClick: []
  metric: [event: 'code_copied' | 'clinic_call']
}>()

const actionError = ref('')
const rules = computed(() =>
  props.entitlement ? props.entitlement.rulesUrl : props.campaign.rulesUrl
)
const summary = computed(() =>
  props.entitlement ? props.entitlement.rulesSummaryText : props.campaign.rulesSummaryText
)
const copied = ref(false)
const flash = ref(0)
let feedbackTimer: number | undefined
onBeforeUnmount(() => window.clearTimeout(feedbackTimer))

function confirmCopy() {
  actionError.value = ''
  copied.value = true
  flash.value++
  window.clearTimeout(feedbackTimer)
  feedbackTimer = window.setTimeout(() => {
    copied.value = false
  }, 2200)
}

const withdrawalStatus = useTemplateRef<HTMLElement>('withdrawalStatus')
const withdrawal = ref<'idle' | 'pending' | 'done' | 'error'>('idle')
async function withdrawReminder() {
  if (withdrawal.value === 'pending' || !props.entitlement?.remindersEnabled) return
  withdrawal.value = 'pending'
  try {
    await $fetch(`/api/public/campaigns/${props.campaign.slug}/reminders`, {
      method: 'POST',
      body: { entitlementId: props.entitlement.id, enabled: false },
      timeout: 15000,
    })
    withdrawal.value = 'done'
    await nextTick()
    if (document.activeElement === document.body)
      withdrawalStatus.value?.focus({ preventScroll: true })
  } catch {
    withdrawal.value = 'error'
  }
}

const effectiveStatus = computed<EntitlementStatus>(
  () => props.entitlement?.status ?? props.entitlementStatus
)
const isActiveVoucher = computed(() => effectiveStatus.value === 'ISSUED')
const effectiveCodeMode = computed(() => props.entitlement?.codeMode ?? props.sector?.codeMode)
const isStaticCode = computed(() => effectiveCodeMode.value === 'STATIC')

const prize = computed(() => props.entitlement ?? props.sector)

const effectiveHeadline = computed(
  () =>
    props.entitlement?.resultHeadline ||
    props.sector?.resultHeadlineOverride ||
    props.campaign.resultHeadline
)

const effectiveDescription = computed(
  () =>
    props.entitlement?.resultDescription ??
    (props.sector?.resultDescriptionOverride || props.campaign.resultDescription)
)
const effectiveResultImage = computed(() =>
  props.entitlement ? props.entitlement.resultImagePath : props.sector?.resultImagePath
)

const effectiveExpiresDisplay = computed(
  () => props.entitlement?.expiresAtMskLabel || props.campaign.expiresDisplay
)

const expiryLabel = computed(() => {
  const label = effectiveExpiresDisplay.value
  return label.charAt(0).toUpperCase() + label.slice(1)
})
const effectiveSqnsUrl = computed(
  () =>
    props.entitlement?.sqnsBookingUrl ||
    props.sector?.sqnsUrlOverride ||
    props.campaign.sqnsBookingUrl
)

const statusBanner = computed(() => {
  switch (effectiveStatus.value) {
    case 'REDEEMED':
      return {
        title: 'Сертификат уже использован',
        detail: 'Погашен ' + (props.entitlement?.redeemedAtMskLabel || 'ранее') + '.',
      }
    case 'EXPIRED':
      return {
        title: 'Срок действия истёк',
        detail: 'Этим сертификатом больше нельзя воспользоваться.',
      }
    case 'VOIDED':
      return {
        title: 'Сертификат аннулирован',
        detail: 'По вопросам обратитесь в клинику.',
      }
    default:
      return null
  }
})
const codeLabel = computed(() => {
  if (!isActiveVoucher.value) return 'Недействующий промокод'
  if (copied.value) return 'Промокод скопирован'
  return isStaticCode.value ? 'Промокод акции' : 'Персональный промокод'
})

async function handleCopy() {
  const ok = await copyTextSafely(props.code)
  if (!ok) {
    copied.value = false
    actionError.value = 'Не удалось скопировать промокод. Выделите его и скопируйте вручную.'
    return
  }
  if (props.entitlement) emit('metric', 'code_copied')
  confirmCopy()
}
</script>

<template>
  <div class="ticket-layout">
    <div v-if="statusBanner" role="status" class="certificate-status">
      <p class="text-section font-semibold">{{ typo(statusBanner.title) }}</p>
      <p>{{ typo(statusBanner.detail) }}</p>
    </div>

    <article
      v-if="prize"
      class="campaign-ticket"
      :data-arrival="arrival"
      :class="{
        'ticket-tied': isActiveVoucher,
        'certificate-inactive': !isActiveVoucher,
      }"
    >
      <GiftFace
        certificate
        :heading-tag="headingTag"
        :prize="prize"
        :title="effectiveHeadline"
        :image="effectiveResultImage"
        :expires="expiryLabel"
      />
      <GiftRibbon v-if="isActiveVoucher" />
      <div class="ticket-actions campaign-deep">
        <div v-if="effectiveStatus !== 'VOIDED'" class="certificate-code">
          <p class="gift-kicker" aria-live="polite">{{ codeLabel }}</p>
          <div class="certificate-field">
            <span class="certificate-value" :style="{ '--chars': code.length }">
              <span :key="flash" :class="{ 'certificate-copied': flash }">{{ code }}</span>
            </span>
            <button
              v-if="isActiveVoucher"
              type="button"
              class="no-print"
              title="Копировать промокод"
              :aria-label="copied ? 'Готово' : 'Копировать'"
              @click="handleCopy"
            >
              <Check v-if="copied" class="animate-reme-mark" aria-hidden="true" />
              <Copy v-else aria-hidden="true" />
            </button>
          </div>
          <p v-if="actionError && isActiveVoucher" role="alert" class="campaign-error">
            {{ actionError }}
          </p>
          <p v-if="isActiveVoucher && effectiveDescription" class="mt-3 text-data text-pretty">
            {{ typo(effectiveDescription) }}
          </p>
        </div>
        <div class="certificate-actions no-print">
          <a
            :data-booking="isActiveVoucher ? '' : undefined"
            :href="isActiveVoucher ? effectiveSqnsUrl : contacts.sqnsBookingUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="campaign-cta"
            @click="isActiveVoucher && emit('sqnsClick')"
          >
            {{
              isActiveVoucher
                ? typo(
                    (entitlement ? entitlement.bookingLabel : sector?.bookingLabel) || 'Записаться'
                  )
                : 'Записаться в клинику'
            }}
            <ArrowUpRight class="size-4 shrink-0" aria-hidden="true" />
          </a>
          <a
            :href="phone.href"
            class="campaign-cta campaign-quiet certificate-call"
            title="Позвонить в клинику"
            aria-label="Позвонить в клинику"
            @click="entitlement && isActiveVoucher && emit('metric', 'clinic_call')"
          >
            <Phone class="size-5" aria-hidden="true" />
          </a>
        </div>
        <p v-if="isActiveVoucher" class="hidden text-label print:block">
          Re’Me Clinic · {{ phone.display }}
        </p>
        <button
          v-if="entitlement?.remindersEnabled && withdrawal !== 'done'"
          type="button"
          class="no-print campaign-text-link w-full text-label"
          :disabled="withdrawal === 'pending'"
          @click="withdrawReminder"
        >
          Отменить напоминание звонком
        </button>
        <p
          v-if="withdrawal === 'done'"
          ref="withdrawalStatus"
          tabindex="-1"
          role="status"
          class="mt-2 text-label"
        >
          Напоминание отменено
        </p>
        <p v-else-if="withdrawal === 'error'" role="alert" class="campaign-error">
          Не удалось отменить напоминание. Попробуйте ещё раз.
        </p>

        <p v-if="cookiesBlocked && isActiveVoucher" class="no-print mt-3 text-label">
          Скопируйте промокод. Без cookie он виден только до закрытия или обновления страницы.
        </p>
      </div>
    </article>
    <div
      v-if="effectiveStatus !== 'VOIDED' && (summary || rules)"
      class="campaign-footer certificate-terms"
    >
      <p v-if="summary">{{ typo(summary) }}</p>
      <CampaignDocumentLink
        v-if="rules && isSafeHttpUrl(rules)"
        kind="rules"
        :campaign="campaign"
        :certificate="!!entitlement"
        :href="rules"
        class="campaign-text-link text-label"
        >Правила акции</CampaignDocumentLink
      >
    </div>
  </div>
</template>

<style scoped>
.certificate-terms {
  margin-top: auto;
}
@container campaign-page (min-width: 56rem) {
  .certificate-terms {
    max-width: var(--ticket);
    margin-top: 1rem;
    padding: 0.75rem;
    border-radius: var(--cmp-radius);
  }
}
.certificate-actions {
  display: grid;
  container-type: inline-size;
  grid-template-columns: minmax(0, 1fr) clamp(44px, 23%, var(--cmp-control-height));
  gap: min(0.625rem, 4%);
}
/* «Записаться в клинику» keeps to one line beside the phone on a 360px screen. */
.certificate-actions .campaign-cta {
  gap: 0.375rem;
  padding-inline: 0.5rem;
}
/* At larger text sizes give the word the space usually occupied by the arrow. */
@container (width < 16rem) {
  .certificate-actions .campaign-cta {
    padding-inline: 0.25rem;
    font-size: min(1.0625rem, 10cqi);
  }
  .certificate-actions [data-booking] svg {
    display: none;
  }
}
.certificate-call {
  border-color: color-mix(in srgb, currentColor 60%, transparent);
}
.certificate-code {
  container-type: inline-size;
  margin-bottom: 1rem;
}
/* The code and what can be done with it are one white field, as tall as the button under it. */
.certificate-field {
  --action-size: clamp(44px, 16cqi, 2.875rem);
  --code-inset: min(1rem, 5cqi);
  display: flex;
  align-items: center;
  min-height: var(--cmp-control-height);
  margin-top: 0.5rem;
  padding-inline: var(--code-inset) 0.25rem;
  color: var(--cmp-paper-ink);
  background: var(--cmp-paper);
  border-radius: var(--cmp-radius);
  --surface-focus: var(--cmp-paper-ink);
}
/* The code never wraps: a plain monospaced letter is 0.6 of its size wide. */
.certificate-value {
  flex: 1;
  min-width: 0;
  font-family: var(--font-family-mono);
  font-size: min(
    1.25rem,
    calc((100cqi - var(--action-size) - var(--code-inset) - 0.5rem) / (var(--chars) * 0.605))
  );
  font-weight: 600;
  white-space: nowrap;
  user-select: all;
}
.certificate-field button {
  display: grid;
  flex: none;
  place-items: center;
  width: var(--action-size);
  height: var(--action-size);
  border-radius: 0.5rem;
  outline-offset: -3px;
  transition: background-color var(--duration-fast) var(--ease-out-standard);
}
.certificate-field button svg {
  width: 1.25rem;
  height: 1.25rem;
}
@media (hover: hover) and (pointer: fine) {
  .certificate-field button:hover {
    background: color-mix(in srgb, var(--cmp-paper-ink) 8%, transparent);
  }
}
.certificate-inactive .certificate-value,
.certificate-inactive :deep(.gift-amount) {
  text-decoration: line-through;
  text-decoration-thickness: 0.04em;
}
.certificate-inactive :deep(.gift-face) {
  background: color-mix(in srgb, var(--cmp-paper-ink) 12%, var(--cmp-paper));
}

@keyframes certificate-copied {
  from {
    background: color-mix(in srgb, var(--cmp-bow) 45%, transparent);
  }
}
.certificate-copied {
  animation: certificate-copied var(--duration-emphasis) var(--ease-out-standard);
}

@media print {
  .certificate-status {
    color: var(--reme-ink-900);
  }
}
</style>
