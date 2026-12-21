<script setup lang="ts">
import { CalendarClock, Gift, ReceiptRussianRuble } from '@lucide/vue'
import CertificateSeal from '~/components/brand/CertificateSeal.vue'
import type { CampaignSectorView } from '~~/shared/constants/presets'
import { prizeLimits, prizeSubtitle, prizeServices } from '~~/shared/domain/public-terms'
import { typo } from '~~/shared/domain/typography'

const props = defineProps<{
  /** The decorative copy inside an opening envelope has no heading or focus target. */
  headingTag?: 'h1' | 'h2'
  prize: Pick<
    CampaignSectorView,
    | 'shortLabel'
    | 'fullTitle'
    | 'serviceLine'
    | 'minCheckRub'
    | 'maxDiscountRub'
    | 'benefitLabel'
    | 'eligibleServices'
  >
  title: string
  certificate?: boolean
  expires?: string
  image?: string | null
  inactive?: boolean
}>()
const subtitle = computed(() => prizeSubtitle(props.prize))
const services = computed(() => prizeServices(props.prize))
const limits = computed(() => prizeLimits(props.prize))
</script>

<template>
  <div class="gift-face" :class="{ 'gift-inactive': inactive }">
    <div>
      <CertificateSeal v-if="certificate && !inactive" class="gift-emblem" />
      <svg
        v-else-if="!certificate"
        viewBox="0 0 84 74"
        class="gift-emblem"
        fill="none"
        aria-hidden="true"
      >
        <g stroke="var(--cmp-gift-bow-primary, #a74f59)" stroke-width=".76">
          <path
            v-for="i in 7"
            :key="i"
            :d="`M42 29 C ${5 + i * 2} -14 ${-14 + i * 4} ${35 - i} 42 29 C ${79 - i * 2} -16 ${99 - i * 4} ${31 - i} 42 29 M42 29 Q ${36 - i} ${49 + i} ${9 + i} ${52 + i} M42 29 C ${51 + i} 38 ${43 + i} ${55 - i} ${61 + i} ${68 - i}`"
          />
        </g>
        <circle
          cx="42"
          cy="29"
          r="4"
          fill="var(--cmp-gift-bow-knot, #b38545)"
          stroke="var(--cmp-gift-bow-shadow, #853b48)"
        />
      </svg>
      <p class="gift-kicker">{{ typo(title) }}</p>
      <component
        :is="headingTag ?? 'p'"
        :id="headingTag && !certificate ? 'campaign-contact-heading' : undefined"
        :tabindex="headingTag ? -1 : undefined"
        class="reme-display gift-amount focus:outline-none"
        :class="{ 'gift-amount-long': prize.shortLabel.length > 8 }"
      >
        {{ typo(prize.shortLabel) }}
      </component>
    </div>
    <p v-if="subtitle" class="gift-subtitle">{{ typo(subtitle) }}</p>
    <img v-if="image" :src="image" alt="" class="max-h-28 w-full rounded-control object-cover" />
    <ul v-if="limits.length || services || expires" class="gift-limits">
      <li v-for="limit in limits" :key="limit">
        <component
          :is="limit === prize.benefitLabel ? Gift : ReceiptRussianRuble"
          aria-hidden="true"
        />
        <span>{{ typo(limit) }}</span>
      </li>
      <li v-if="services">
        <Gift aria-hidden="true" /><span>{{ typo(services) }}</span>
      </li>
      <li v-if="expires">
        <CalendarClock aria-hidden="true" /><span>{{ typo(expires) }}</span>
      </li>
    </ul>
  </div>
</template>
