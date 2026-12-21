<script setup lang="ts">
import { ArrowUpRight, Check, Copy, ImageDown } from '@lucide/vue'
import GiftFace from './GiftFace.vue'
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

    /** Only a newly issued certificate gets an entrance. */
    arriving?: boolean
    /** The constructor preview renders the prize one level below its own h1. */
    headingTag?: 'h1' | 'h2'
  }>(),
  {
    entitlement: null,
    sector: undefined,
    entitlementStatus: 'ISSUED',
    cookiesBlocked: false,
    arriving: false,
    headingTag: 'h1',
  }
)

const emit = defineEmits<{
  sqnsClick: []
  metric: [event: 'code_copied' | 'certificate_download']
}>()

const actionError = ref('')
const rules = computed(() =>
  props.entitlement ? props.entitlement.rulesUrl : props.campaign.rulesUrl
)
const summary = computed(() =>
  props.entitlement ? props.entitlement.rulesSummaryText : props.campaign.rulesSummaryText
)
const feedback = ref<'copy' | 'download' | null>(null)
const copied = computed(() => feedback.value === 'copy')
const flash = ref(0)
let feedbackTimer: number | undefined
onBeforeUnmount(() => window.clearTimeout(feedbackTimer))

function confirmAction(action: 'copy' | 'download') {
  actionError.value = ''
  feedback.value = action
  flash.value++
  window.clearTimeout(feedbackTimer)
  feedbackTimer = window.setTimeout(() => {
    feedback.value = null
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
  if (feedback.value === 'download') return 'Загрузка сертификата началась'
  return isStaticCode.value ? 'Промокод акции' : 'Персональный промокод'
})

const artwork = computed(() => {
  if (props.entitlement) return props.entitlement
  const sector = props.sector
  if (!sector) return null
  return {
    code: props.code,
    resultHeadline: effectiveHeadline.value,
    eligibleServices: sector.eligibleServices,
    codeMode: sector.codeMode ?? ('AUTO_GENERATED' as const),
    shortLabel: sector.shortLabel,
    benefitLabel: sector.benefitLabel,
    fullTitle: sector.fullTitle ?? '',
    serviceLine: sector.serviceLine,
    minCheckRub: sector.minCheckRub ?? null,
    maxDiscountRub: sector.maxDiscountRub,
    expiresAtMskLabel: effectiveExpiresDisplay.value,
  }
})
const saveLabel = computed(() =>
  props.entitlement ? 'Сохранить сертификат как картинку' : 'Скачать образец сертификата'
)
const savingImage = ref(false)
async function saveImage() {
  const voucher = artwork.value
  const sample = !props.entitlement
  if (!voucher || !isActiveVoucher.value || savingImage.value) return
  savingImage.value = true
  try {
    const { certificateImage } = await import('~/utils/certificateImage')
    const blob = await certificateImage(voucher, props.campaign.presetId, phone.display, sample)
    if (artwork.value !== voucher || !isActiveVoucher.value) return
    const download = document.createElement('a')
    download.href = URL.createObjectURL(blob)
    download.download = sample ? 'ReMe-sample.png' : 'ReMe-certificate.png'
    // Let WebKit finish reading the blob before releasing it.
    window.setTimeout(() => URL.revokeObjectURL(download.href), 30_000)
    download.click()
    confirmAction('download')
    if (!sample) emit('metric', 'certificate_download')
  } catch {
    feedback.value = null
    actionError.value =
      'Не удалось сохранить картинку. Сделайте снимок экрана или скопируйте промокод.'
  } finally {
    savingImage.value = false
  }
}

async function handleCopy() {
  const ok = await copyTextSafely(props.code)
  if (!ok) {
    feedback.value = null
    actionError.value = 'Не удалось скопировать промокод. Выделите его и скопируйте вручную.'
    return
  }
  if (props.entitlement) emit('metric', 'code_copied')
  confirmAction('copy')
}
</script>

<template>
  <div class="ticket-layout">
    <div v-if="statusBanner" role="status" class="certificate-status">
      <p class="font-semibold">{{ typo(statusBanner.title) }}</p>
      <p class="mt-1">{{ typo(statusBanner.detail) }}</p>
    </div>

    <article
      v-if="prize"
      class="campaign-ticket"
      :class="{ 'certificate-arrive': arriving, 'certificate-inactive': !isActiveVoucher }"
    >
      <GiftFace
        class="certificate-face relative isolate overflow-hidden"
        certificate
        :heading-tag="headingTag"
        :prize="prize"
        :title="effectiveHeadline"
        :inactive="!isActiveVoucher"
        :image="effectiveResultImage"
        :expires="expiryLabel"
      />
      <div class="ticket-actions">
        <div v-if="effectiveStatus !== 'VOIDED'">
          <p class="mb-1.5 text-data font-semibold text-[var(--cmp-cta-bg)]" aria-live="polite">
            {{ codeLabel }}
          </p>
          <div
            class="certificate-code relative isolate flex items-center justify-between gap-1 overflow-hidden rounded-card ps-3.5"
          >
            <span
              v-if="flash && isActiveVoucher"
              :key="flash"
              aria-hidden="true"
              class="certificate-code-flash pointer-events-none absolute inset-0 -z-10"
            />
            <span
              class="min-w-0 font-mono wrap-anywhere select-all tabular-nums"
              :class="{ 'font-semibold': isActiveVoucher }"
              >{{ code }}</span
            >
            <div v-if="isActiveVoucher" class="no-print flex shrink-0 items-center">
              <button
                type="button"
                title="Копировать промокод"
                :aria-label="copied ? 'Готово' : 'Копировать'"
                @click.stop="handleCopy"
              >
                <Check v-if="copied" class="animate-reme-mark" aria-hidden="true" />
                <Copy v-else aria-hidden="true" />
              </button>
              <button
                type="button"
                :disabled="!artwork"
                :aria-busy="savingImage || undefined"
                :aria-label="saveLabel"
                :title="saveLabel"
                @click.stop="saveImage"
              >
                <Check
                  v-if="feedback === 'download'"
                  class="animate-reme-mark"
                  aria-hidden="true"
                />
                <ImageDown v-else aria-hidden="true" />
              </button>
            </div>
          </div>
          <p v-if="actionError && isActiveVoucher" role="alert" class="mt-2 text-label">
            {{ actionError }}
          </p>
          <p v-if="isActiveVoucher && effectiveDescription" class="mt-3 text-data">
            {{ typo(effectiveDescription) }}
          </p>
        </div>
        <a
          :data-booking="isActiveVoucher ? '' : undefined"
          :href="isActiveVoucher ? effectiveSqnsUrl : contacts.sqnsBookingUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="campaign-cta no-print w-full"
          :class="{ 'mt-5': effectiveStatus !== 'VOIDED' }"
          @click.stop="isActiveVoucher && emit('sqnsClick')"
        >
          <span class="min-w-0 text-center text-balance wrap-anywhere">{{
            isActiveVoucher
              ? typo(
                  (entitlement ? entitlement.bookingLabel : sector?.bookingLabel) || 'Записаться'
                )
              : 'Записаться в клинику'
          }}</span>
          <ArrowUpRight class="size-4 shrink-0" aria-hidden="true" />
        </a>
        <button
          v-if="entitlement?.remindersEnabled && withdrawal !== 'done'"
          type="button"
          class="no-print min-h-11 text-label underline underline-offset-4"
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
          class="text-label"
        >
          Напоминание отменено
        </p>
        <p v-else-if="withdrawal === 'error'" role="alert" class="text-label">
          Не удалось отменить напоминание. Попробуйте ещё раз.
        </p>

        <p v-if="cookiesBlocked && isActiveVoucher" class="no-print mt-3 text-label">
          Сохраните сертификат. Без cookie он доступен только до закрытия или обновления страницы.
        </p>
        <div
          class="mt-2 -mb-3 flex flex-wrap items-center justify-between gap-x-2 text-label font-medium"
        >
          <span>Re’Me Clinic</span>
          <a
            :href="phone.href"
            class="campaign-text-link px-0 text-label whitespace-nowrap tabular-nums no-underline hover:underline"
            @click.stop
          >
            {{ phone.display }}
          </a>
        </div>
      </div>
    </article>
    <div
      v-if="effectiveStatus !== 'VOIDED' && (summary || rules)"
      class="certificate-terms mt-3 text-center text-label text-balance"
    >
      <p v-if="summary">{{ typo(summary) }}</p>
      <CampaignDocumentLink
        v-if="rules && isSafeHttpUrl(rules)"
        kind="rules"
        :campaign="campaign"
        :certificate="!!entitlement"
        :href="rules"
        class="campaign-text-link underline underline-offset-4"
        >Правила акции</CampaignDocumentLink
      >
    </div>
  </div>
</template>

<style scoped>
.certificate-status {
  margin-bottom: 0.625rem;
  padding: 1.1875rem 1.25rem;
  border-radius: var(--radius-card-token);
  background: var(--cmp-cert-status-bg);
  color: var(--cmp-cert-face-ink);
  font-size: var(--text-data);
  line-height: 1.4;
}
.certificate-status > :first-child {
  font-size: var(--text-section);
}
.certificate-inactive .certificate-code {
  background: var(--cmp-cert-inactive-bg);
  color: var(--cmp-cert-face-accent);
}
.certificate-inactive .ticket-actions {
  --cmp-cta-bg: var(--cmp-cert-face-bg);
  --cmp-cta-bg-hover: var(--cmp-cert-status-bg);
  --cmp-cta-ink: var(--cmp-cert-face-ink);
}
@container campaign-page (width < 24rem) {
  .certificate-status {
    padding: 0.6875rem 1rem;
  }
  .certificate-status > :first-child {
    font-size: var(--text-body);
  }
  .certificate-inactive .campaign-cta:not(:first-child) {
    margin-top: 0.75rem;
  }
}
@container campaign-page (min-width: 56rem) {
  .certificate-status {
    margin-bottom: 0;
    padding: 1.375rem clamp(1.875rem, 2.8cqw, 2.5rem);
    border-radius: var(--radius-card-token) var(--radius-card-token) 0 0;
  }
  .certificate-inactive {
    box-shadow: none;
    border-top-left-radius: 0;
    border-top-right-radius: 0;
  }
  .certificate-inactive .ticket-actions {
    border-top-right-radius: 0;
  }
}
.certificate-terms {
  margin-inline: auto;
  width: fit-content;
  max-width: 42rem;
  padding-inline: 1rem;
  border-radius: var(--radius-card-token);
  background: color-mix(in srgb, var(--cmp-canvas) 94%, transparent);
}
.certificate-terms:has(p) {
  padding-block: 0.75rem;
}
/* As tall as the action under it (.campaign-cta): the 44px buttons sit in an even inset. */
.certificate-code {
  min-height: 3rem;
  padding-block: 0.125rem;
  padding-inline-end: 0.125rem;
  background: var(--cmp-cert-face-bg);
  color: var(--cmp-cert-face-ink);
  font-size: var(--text-data);
  --surface-focus: var(--cmp-cert-face-ink);
}
@container campaign-page (min-width: 68rem) {
  .certificate-code {
    min-height: 3.25rem;
    padding-block: 0.25rem;
    padding-inline-end: 0.25rem;
  }
}
.certificate-code button {
  display: grid;
  place-items: center;
  /* Keep adjacent actions at least 24 CSS pixels apart after preview scaling and rounding. */
  width: max(2.75rem, var(--preview-min-target, 0px));
  height: max(2.75rem, var(--preview-min-target, 0px));
  border-radius: var(--radius-control-token);
  outline-offset: -3px;
}
@media (hover: hover) and (pointer: fine) {
  .certificate-code button:hover {
    background: rgb(32 32 24 / 7%);
  }
}
.certificate-code svg {
  width: 1.125rem;
  height: 1.125rem;
}
@keyframes certificate-draw {
  from {
    opacity: 0;
    transform: translateY(0.75rem);
  }
}

.certificate-arrive {
  animation: certificate-draw var(--duration-emphasis) var(--ease-out-standard) both;
}

@media (prefers-reduced-motion: reduce) {
  .certificate-arrive {
    animation: reme-fade-in var(--duration-base) linear both;
  }
}

/* As the certificate settles, one band of foil light crosses its face. */
@media (prefers-reduced-motion: no-preference) {
  @keyframes certificate-foil {
    from {
      transform: translateX(-120%) skewX(-16deg);
    }
    to {
      transform: translateX(320%) skewX(-16deg);
    }
  }

  .certificate-arrive .certificate-face::after {
    position: absolute;
    content: '';
    inset-block: 0;
    left: 0;
    z-index: -1;
    width: 40%;
    background: linear-gradient(
      100deg,
      transparent 15%,
      color-mix(in srgb, var(--reme-champagne) 30%, transparent) 50%,
      transparent 85%
    );
    pointer-events: none;
    animation: certificate-foil var(--duration-glint) var(--ease-out-standard) var(--duration-base)
      both;
  }
}

@keyframes certificate-code-flash {
  0% {
    opacity: 0;
  }
  25% {
    opacity: 1;
  }
  100% {
    opacity: 0;
  }
}

.certificate-code-flash {
  background: color-mix(in srgb, var(--cmp-accent) 18%, transparent);
  animation: certificate-code-flash var(--duration-emphasis) var(--ease-out-standard) both;
}

@media print {
  .campaign-ticket {
    display: block;
    overflow: visible;
    box-shadow: none;
    border: 1px solid currentColor;
    break-inside: avoid;
  }
  .ticket-layout {
    width: min(100%, 190mm);
    padding: 8mm;
  }
  .ticket-actions {
    --cmp-ink: var(--reme-ink-900);
    border-top: 1px dashed currentColor;
    border-radius: 0;
    box-shadow: none;
  }
  .ticket-actions,
  .certificate-code,
  .certificate-status,
  .certificate-terms,
  .certificate-face {
    background: transparent;
    color: var(--reme-ink-900);
    min-height: 0;
  }
  .ticket-actions [aria-live] {
    color: inherit;
  }
  .ticket-actions > :last-child {
    margin-bottom: 0;
  }
  .certificate-code {
    padding: 0;
    min-height: 0;
    font-size: var(--text-section);
  }
}
</style>
