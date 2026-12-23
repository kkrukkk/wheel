<script setup lang="ts">
import type { EntitlementEffectiveStatus } from '~~/shared/constants/domain'
import { formatEntitlementStatusRu } from '~~/shared/domain/entitlement-state'

const props = defineProps<{ status: EntitlementEffectiveStatus }>()
const state = computed(() => formatEntitlementStatusRu(props.status))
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
