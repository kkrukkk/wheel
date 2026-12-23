<script setup lang="ts">
import { MONOGRAM_PATH } from '~~/shared/constants/reme-wordmark'
import { getPresetById, type PresetId, type WheelRimStyle } from '~~/shared/constants/presets'
import { buildSlicePath, POINTER_PATH, WHEEL, wheelMetal } from '~~/shared/domain/wheel'
import WheelRim from './WheelRim.vue'

const props = withDefaults(
  defineProps<{ colors: string[]; presetId: PresetId; rim?: WheelRimStyle }>(),
  { rim: 'architectural' }
)
const { size, centre, disc, hub } = WHEEL
const metal = computed(() => wheelMetal(getPresetById(props.presetId).palette, props.rim))
// Drawn at rest: the first prize stands under the pointer, as on the page.
const slices = computed(() => {
  const step = 360 / Math.max(1, props.colors.length)
  return props.colors.map((color, i) => ({
    color,
    path: buildSlicePath(centre, centre, disc, (i - 0.5) * step, (i + 0.5) * step),
  }))
})
</script>

<template>
  <svg :viewBox="`0 -52 ${size} ${size + 52}`" aria-hidden="true" class="block shrink-0">
    <WheelRim
      :rim="rim"
      :metal="metal"
      :sectors="colors.length"
      :transform="`rotate(${-180 / Math.max(1, colors.length)} ${centre} ${centre})`"
    />
    <path
      v-for="(slice, i) in slices"
      :key="i"
      :d="slice.path"
      :fill="slice.color"
      :stroke="metal.divider"
      stroke-width="3"
    />
    <circle
      :cx="centre"
      :cy="centre"
      :r="hub"
      :fill="metal.hub"
      :stroke="metal.divider"
      stroke-width="4"
    />
    <path
      :d="MONOGRAM_PATH"
      transform="translate(224 235) scale(1.1) translate(-21 -20.5)"
      :fill="metal.hubInk"
    />
    <path
      :d="POINTER_PATH"
      transform="translate(250 58) scale(3) translate(-12 -33)"
      :fill="metal.pointer"
      :stroke="metal.pointerEdge"
      stroke-width="1.6"
    />
  </svg>
</template>
