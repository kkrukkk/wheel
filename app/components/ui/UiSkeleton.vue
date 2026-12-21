<script setup lang="ts">
withDefaults(
  defineProps<{
    heightClass?: string
    widthClass?: string
    roundedClass?: string
  }>(),
  {
    heightClass: 'h-4',
    widthClass: 'w-full',
    roundedClass: 'rounded-sm',
  }
)
</script>

<template>
  <div
    aria-hidden="true"
    class="animate-pulse bg-surface-elevated"
    :class="[heightClass, widthClass, roundedClass]"
  />
</template>
