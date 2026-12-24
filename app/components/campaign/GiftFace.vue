<script setup lang="ts">
import { CalendarClock, CalendarDays, MapPin } from '@lucide/vue'
import GiftAmount from './GiftAmount.vue'
import GiftBow from './GiftBow.vue'
import CertificateSeal from '~/components/brand/CertificateSeal.vue'
import type { CampaignSectorView } from '~~/shared/constants/presets'
import { prizeLimits, prizeSubtitle, prizeServices } from '~~/shared/domain/public-terms'
import { eventDayLabel } from '~~/shared/domain/invite'
import { typo } from '~~/shared/domain/typography'
import type { InviteEvent } from '~~/shared/schemas/campaign'

const props = defineProps<{
  /** The decorative copy inside an opening envelope has no heading or focus target. */
  headingTag?: 'h1' | 'h2' | 'h3'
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
  nextTitle?: string
  certificate?: boolean
  paper?: boolean
  expires?: string
  /** An invitation says when and where to come. */
  event?: InviteEvent | null
  image?: string | null
}>()
const subtitle = computed(() => prizeSubtitle(props.prize))
const terms = computed(() =>
  [...prizeLimits(props.prize), prizeServices(props.prize)].filter((term) => !!term)
)
</script>

<template>
  <div class="gift-face" :class="{ 'campaign-paper': paper || certificate }">
    <CertificateSeal v-if="certificate" class="gift-emblem gift-seal" />
    <!-- On paper the ribbon ties the whole ticket instead. -->
    <GiftBow v-else-if="!paper" class="gift-emblem gift-bow" />
    <p class="gift-kicker" :data-next-title="nextTitle && typo(nextTitle)">
      <span>{{ typo(title) }}</span>
    </p>
    <GiftAmount
      :id="headingTag && !certificate ? 'campaign-contact-heading' : undefined"
      :tag="headingTag"
      :tabindex="headingTag ? -1 : undefined"
      :label="prize.shortLabel"
    />
    <p v-if="subtitle" class="gift-subtitle">{{ typo(subtitle) }}</p>
    <img v-if="image" :src="image" alt="" class="mt-4 max-h-28 w-full rounded-card object-cover" />
    <ul v-if="terms.length || expires || event" class="gift-limits">
      <template v-if="event">
        <li class="flex gap-2 font-semibold">
          <CalendarDays class="mt-px size-4.5 shrink-0" aria-hidden="true" />
          <span>{{ typo(eventDayLabel(event)) }}</span>
        </li>
        <li v-if="event.place" class="flex gap-2">
          <MapPin class="mt-px size-4.5 shrink-0" aria-hidden="true" />
          <span class="min-w-0 wrap-anywhere">{{ typo(event.place) }}</span>
        </li>
      </template>
      <li v-for="term in terms" :key="term">{{ typo(term) }}</li>
      <li v-if="expires" class="flex items-center gap-2 font-semibold text-balance">
        <CalendarClock class="size-4.5 shrink-0" aria-hidden="true" />
        {{ expires }}
      </li>
    </ul>
  </div>
</template>
