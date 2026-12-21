<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    label: string
    remaining: number | null
    cap: number | null
    lowThreshold?: number
  }>(),
  {
    lowThreshold: 3,
  }
)

const pct = computed(() => {
  if (props.cap === null || props.remaining === null || props.cap <= 0) return 100
  return Math.max(0, Math.min(100, Math.round((props.remaining / props.cap) * 100)))
})

const tone = computed<'neutral' | 'ok' | 'warn' | 'danger'>(() => {
  if (props.cap === null || props.remaining === null) return 'neutral'
  if (props.remaining === 0) return 'danger'
  if (props.remaining <= props.lowThreshold) return 'warn'
  return 'ok'
})
</script>

<template>
  <div class="w-full max-w-40 space-y-1.5">
    <div class="flex items-center justify-between gap-2 text-caption tabular-nums">
      <span class="truncate text-ink-secondary">{{ label }}</span>
      <span
        class="shrink-0 font-medium"
        :class="
          tone === 'danger'
            ? 'text-status-danger'
            : tone === 'warn'
              ? 'text-status-warning'
              : 'text-ink'
        "
      >
        {{ cap === null ? '∞' : `${remaining}/${cap}` }}
      </span>
    </div>
    <div v-if="cap !== null" class="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
      <div
        class="h-full rounded-full"
        :class="
          tone === 'danger'
            ? 'bg-status-danger-dot'
            : tone === 'warn'
              ? 'bg-status-warning-dot'
              : tone === 'ok'
                ? 'bg-accent'
                : 'bg-meter-idle'
        "
        :style="{ width: pct + '%' }"
      />
    </div>
  </div>
</template>
