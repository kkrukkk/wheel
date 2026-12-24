<script setup lang="ts">
import type { EntitlementEffectiveStatus } from '~~/shared/constants/domain'
import { ARRIVAL_LABEL, formatEntitlementStatusRu } from '~~/shared/domain/entitlement-state'

const props = defineProps<{
  status: EntitlementEffectiveStatus
  /** A ticket to an event: its guest arrives, there is nothing to redeem. */
  event?: boolean
}>()
const state = computed(() =>
  formatEntitlementStatusRu(props.status, props.event ? ARRIVAL_LABEL : undefined)
)
const colors = {
  success: 'text-status-success',
  warning: 'text-status-warning',
  danger: 'text-status-danger',
  neutral: 'text-ink-secondary',
}
</script>

<template>
  <span class="inline-flex items-baseline gap-1.5 font-medium" :class="colors[state.tone]">
    <span aria-hidden="true" class="size-1.5 shrink-0 self-center rounded-full bg-current" />
    {{ state.label }}
  </span>
</template>
