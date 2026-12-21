<script setup lang="ts">
import { MONOGRAM_PATH } from '~~/shared/constants/reme-wordmark'
import { buildSlicePath, wheelRimTones } from '~~/shared/domain/wheel'
import type { PresetId, WheelRimStyle } from '~~/shared/constants/presets'
const props = withDefaults(
  defineProps<{ colors: string[]; rim?: WheelRimStyle; presetId?: PresetId }>(),
  {
    rim: 'architectural',
    presetId: undefined,
  }
)
const tone = computed(() => wheelRimTones(props.rim, props.presetId))
const slices = computed(() => {
  const step = 360 / Math.max(1, props.colors.length)
  return props.colors.map((color, i) => ({
    color,
    d: buildSlicePath(50, 50, 42, (i - 0.5) * step, (i + 0.5) * step),
  }))
})
</script>
<template>
  <svg viewBox="0 0 100 100" aria-hidden="true" class="block shrink-0">
    <circle cx="50" cy="50" r="48.5" :fill="tone.band" :stroke="tone.bandLine" stroke-width="0.8" />
    <circle cx="50" cy="50" r="45" fill="none" :stroke="tone.bandLine" stroke-width="0.4" />
    <path
      v-for="(slice, i) in slices"
      :key="i"
      :d="slice.d"
      :fill="slice.color"
      :stroke="tone.divider"
      stroke-width=".5"
    />
    <circle cx="50" cy="50" r="9.5" :fill="tone.hubBg" :stroke="tone.hubLine" stroke-width="0.6" />
    <path
      :d="MONOGRAM_PATH"
      transform="translate(44 46.6) scale(.255) translate(-21 -20.5)"
      :fill="tone.hubInk"
    />
    <path d="M 50 0 L 53 3.4 L 50 11 L 47 3.4 Z" :fill="tone.pointerA" />
  </svg>
</template>
