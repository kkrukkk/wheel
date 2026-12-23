<script setup lang="ts">
import { CalendarClock, Gift, ReceiptRussianRuble } from '@lucide/vue'
import type { CertificateConditions, LeadDetailDTO } from '~~/shared/domain/lead-detail'
import { certificateRestrictions, prizeLimits } from '~~/shared/domain/public-terms'

const props = defineProps<{
  item: CertificateConditions &
    Pick<LeadDetailDTO, 'expiresAtMsk' | 'originalExpiresAtMsk' | 'prizeNominal' | 'prizeTitle'>
  /** The card already says the date in its status. */
  hideExpiry?: boolean
}>()
const extended = computed(() => props.item.expiresAtMsk !== props.item.originalExpiresAtMsk)
const limits = computed(() =>
  prizeLimits({
    ...props.item,
    shortLabel: props.item.prizeNominal,
    fullTitle: props.item.prizeTitle,
  })
)
</script>

<template>
  <div class="space-y-1.5 wrap-anywhere text-pretty text-ink-secondary">
    <p v-if="!hideExpiry || extended" class="flex items-start gap-2 tabular-nums">
      <CalendarClock aria-hidden="true" class="mt-0.5 size-4 shrink-0 text-ink-muted" />
      <span>
        <template v-if="!hideExpiry">До {{ item.expiresAtMsk }}</template>
        <span v-if="extended" class="block text-label">
          Изначально до {{ item.originalExpiresAtMsk }}
        </span>
      </span>
    </p>
    <!-- The same marks as on the guest's certificate: a gift for the item, a rouble receipt for money. -->
    <p
      v-for="limit in limits"
      :key="limit"
      class="flex items-start gap-2 font-medium text-ink tabular-nums"
    >
      <component
        :is="limit === item.benefitLabel ? Gift : ReceiptRussianRuble"
        aria-hidden="true"
        class="mt-0.5 size-4 shrink-0 text-ink-muted"
      />
      {{ limit }}
    </p>
    <p>Услуги: {{ item.eligibleServices }}</p>
    <p class="text-label text-pretty">
      {{ certificateRestrictions(item).replaceAll(' · ', '\u00a0· ') }}
    </p>
  </div>
</template>
