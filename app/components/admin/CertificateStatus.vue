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
  <span :class="colors[state.tone]">{{ state.label }}</span>
</template>
