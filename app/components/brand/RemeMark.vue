<script setup lang="ts">
import { MONOGRAM_PATH, WORDMARK_PATH, WORDMARK_VIEW_BOX } from '~~/shared/constants/reme-wordmark'
/**
 * Official Re'Me Clinic vector marks extracted verbatim from reme-clinic.ru:
 * - wordmark: RE\ME (from official logo-ReMe-grey.svg)
 * - monogram: RE'   (from official short-logo-ReMe-blac.svg)
 * Normalized to fill="currentColor" with zero duplicate IDs or <style> leaks.
 */
const props = withDefaults(
  defineProps<{
    variant?: 'wordmark' | 'monogram'
    label?: string
  }>(),
  {
    variant: 'wordmark',
    label: 'Re’Me Clinic',
  }
)

// Trimmed to the drawing: the container sets the clear space around the mark.
const viewBox = computed(() =>
  props.variant === 'monogram' ? '21 20.5 47.6 27.2' : WORDMARK_VIEW_BOX.join(' ')
)

const pathD = computed(() => (props.variant === 'monogram' ? MONOGRAM_PATH : WORDMARK_PATH))
</script>

<template>
  <svg
    :viewBox="viewBox"
    fill="currentColor"
    role="img"
    :aria-label="label"
    class="inline-block shrink-0 select-none"
  >
    <path :d="pathD" />
  </svg>
</template>
