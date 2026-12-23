<script setup lang="ts">
import { NuxtLink } from '#components'
import { ArrowUpRight } from '@lucide/vue'
import { formatRuNumber } from '~~/shared/constants/presets'
import type { EntitlementEffectiveStatus } from '~~/shared/constants/domain'
import type { LeadPeriod } from '~~/shared/schemas/admin'
import { periodDates } from '~/utils/leadPeriod'

const props = defineProps<{
  campaignId: string
  /** In a comparison row, the visible campaign title sits outside this link. */
  campaignName?: string
  period: LeadPeriod
  status?: EntitlementEffectiveStatus
  visited?: boolean
  label: string
  count: number
}>()

const link = computed(() => ({
  to: {
    path: '/admin/leads',
    query: {
      campaignId: props.campaignId === 'ALL' ? undefined : props.campaignId,
      status: props.status,
      visited: props.visited ? '1' : undefined,
      ...props.period,
    },
  },
}))
</script>

<template>
  <component
    :is="count ? NuxtLink : 'span'"
    v-bind="count ? link : {}"
    class="flex min-h-target rounded-control text-label tabular-nums dense:min-h-9"
    :class="[
      count ? 'hover:bg-canvas' : 'text-ink-secondary',
      campaignName
        ? 'flex-col items-start justify-center gap-0.5 @work:flex-row @work:items-center @work:justify-end @work:pr-2'
        : '-mx-2 items-center justify-between gap-2 px-2',
    ]"
  >
    <span
      class="inline-flex items-center gap-1.5"
      :class="{ 'text-ink-secondary @work:sr-only': campaignName }"
    >
      <slot />
      {{ label }}
    </span>
    <span class="inline-flex items-center gap-1.5 font-semibold" :class="{ 'text-accent': count }">
      {{ formatRuNumber(count) }}
      <ArrowUpRight aria-hidden="true" class="size-3.5 shrink-0" :class="{ invisible: !count }" />
    </span>
    <span v-if="count" class="sr-only">
      <template v-if="campaignName"> · {{ campaignName }}</template>
      · {{ periodDates(period) }}. Открыть заявки
    </span>
  </component>
</template>
