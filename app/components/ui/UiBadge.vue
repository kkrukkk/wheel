<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    tone?: 'success' | 'warning' | 'danger' | 'neutral' | 'brand'
    dot?: boolean
    size?: 'sm' | 'md'
  }>(),
  {
    tone: 'neutral',
    dot: false,
    size: 'md',
  }
)

const toneClasses = computed(() => {
  switch (props.tone) {
    case 'success':
      return {
        wrap: 'bg-status-success-bg text-status-success',
        dot: 'bg-status-success-dot',
      }
    case 'warning':
      return {
        wrap: 'bg-status-warning-bg text-status-warning',
        dot: 'bg-status-warning-dot',
      }
    case 'danger':
      return {
        wrap: 'bg-status-danger-bg text-status-danger',
        dot: 'bg-status-danger-dot',
      }
    case 'brand':
      return {
        wrap: 'bg-badge-brand-bg text-badge-brand-ink',
        dot: 'bg-badge-brand-dot',
      }
    default:
      return {
        wrap: 'bg-badge-neutral-bg text-badge-neutral-ink',
        dot: 'bg-badge-neutral-dot',
      }
  }
})
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center gap-1.5 rounded-sm font-medium whitespace-nowrap"
    :class="[
      toneClasses.wrap,
      size === 'sm' ? 'px-2 py-0.5 text-caption' : 'px-2.5 py-1 text-label',
    ]"
  >
    <span
      v-if="dot"
      aria-hidden="true"
      class="size-1.5 shrink-0 rounded-full"
      :class="toneClasses.dot"
    />
    <slot />
  </span>
</template>
