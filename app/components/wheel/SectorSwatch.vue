<script setup lang="ts">
/**
 * A sector's colour drawn as a small wedge of the wheel, so a white or pale sector still reads
 * as a colour sample and never as an empty checkbox or radio button.
 */
defineProps<{ color: string }>()
</script>

<template>
  <svg viewBox="0 0 16 16" class="size-4 shrink-0" aria-hidden="true" focusable="false">
    <path
      d="M8 14.5 L2.2 4.1 A 11.6 11.6 0 0 1 13.8 4.1 Z"
      :fill="color"
      stroke="rgba(31, 29, 26, 0.42)"
      stroke-width="1"
      stroke-linejoin="round"
    />
  </svg>
</template>
