<script setup lang="ts">
import RemeMark from '~/components/brand/RemeMark.vue'
import WheelSvg from '~/components/wheel/WheelSvg.vue'
import { useWheelSpin } from '~/composables/useWheelSpin'
import type { WheelRimStyle } from '~~/shared/constants/presets'
import {
  wheelPointerPosition,
  type WheelSectorDisplay,
  type WheelTextMode,
} from '~~/shared/domain/wheel'

const props = withDefaults(
  defineProps<{
    sectors: WheelSectorDisplay[]
    rimStyle?: WheelRimStyle
    textMode?: WheelTextMode
    selectedSectorId?: string | null
    editPrize?: (id: string) => void
    /** Lights the wedge a finished spin landed on; never re-aims the wheel. */
    landedSectorId?: string | null
    sizeClass?: string
  }>(),
  {
    rimStyle: 'architectural',
    textMode: 'auto',
    selectedSectorId: null,
    editPrize: undefined,
    landedSectorId: null,
    sizeClass: 'w-full max-w-[min(73cqw,20.5rem)] @3xl:max-w-[31rem]',
  }
)

const rotorRef = ref<HTMLElement | null>(null)
const pointerRef = ref<HTMLElement | null>(null)

const pointerPosition = computed(() => wheelPointerPosition())
const pointerDeg = computed(() => (pointerPosition.value === 'right' ? 90 : 0))

const sliceCount = computed(() => Math.max(1, props.sectors.length))
const selectedIndex = computed(() =>
  props.sectors.findIndex((sector) => sector.id === props.selectedSectorId)
)

const { currentDeg, labelDeg, spinTo, focusSector, restore } = useWheelSpin({
  rotorRef,
  pointerRef,
  pointerDeg: () => pointerDeg.value,
  initialDeg:
    pointerDeg.value - ((Math.max(0, selectedIndex.value) + 0.5) * 360) / sliceCount.value,
})

watch([selectedIndex, sliceCount, pointerDeg], ([index, count]) => {
  focusSector(Math.max(0, index), count)
})

// One drawing for every rim style: hairline dividers and a fine retaining ring.
const wheelProps = {
  dividerWidth: 1.2,
  dividerOpacity: 0.7,
  retainingRingWidth: 1.2,
  retainingRingOpacity: 0.9,
}

defineExpose({
  restore: (index: number, ratio: number) => restore(index, props.sectors.length, ratio),
  spinTo: (winIndex: number, onFinish: () => void, landingOffsetRatio: number) =>
    spinTo({
      winIndex,
      sliceCount: props.sectors.length,
      landingOffsetRatio,
      onFinish,
    }),
})
</script>

<template>
  <div class="relative mx-auto" :class="sizeClass" :data-wheel-rim="rimStyle">
    <div class="relative isolate aspect-square w-full rounded-full">
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 rounded-full"
        style="box-shadow: var(--wheel-shadow)"
      />
      <!-- The pointer: one finial at 12 o'clock; its tones come from the rim tokens. -->
      <div
        ref="pointerRef"
        class="wheel-pointer pointer-events-none absolute -top-1 left-1/2 z-20 w-[min(6.5%,28px)] -translate-x-1/2"
      >
        <svg class="h-auto w-full" viewBox="0 0 26 46" aria-hidden="true">
          <polygon points="13,44 3,13 13,4" fill="var(--wheel-pointer-a)" />
          <polygon points="13,44 23,13 13,4" fill="var(--wheel-pointer-b)" />
          <line
            x1="13"
            y1="15"
            x2="13"
            y2="40"
            stroke="var(--wheel-pointer-line)"
            stroke-width="0.9"
          />
          <circle
            cx="13"
            cy="12"
            r="3.2"
            fill="var(--wheel-pointer-dot)"
            stroke="var(--wheel-hub-bg)"
            stroke-width="1.2"
          />
        </svg>
      </div>

      <!-- Clip the rotating square to keep it from adding document overflow. -->
      <div class="absolute inset-0 overflow-hidden rounded-full">
        <div
          ref="rotorRef"
          class="h-full w-full"
          :style="{ transform: 'rotate(' + currentDeg + 'deg)' }"
        >
          <WheelSvg
            :sectors="sectors"
            :text-mode="textMode"
            :pointer-position="pointerPosition"
            divider-color="var(--wheel-divider)"
            :divider-width="wheelProps.dividerWidth"
            :divider-opacity="wheelProps.dividerOpacity"
            retaining-ring-color="var(--wheel-ring)"
            :retaining-ring-width="wheelProps.retainingRingWidth"
            :retaining-ring-opacity="wheelProps.retainingRingOpacity"
            highlight-stroke-color="var(--wheel-highlight)"
            depleted-fill="var(--wheel-depleted)"
            depleted-ink="var(--wheel-depleted-ink)"
            depleted-hatch-color="var(--wheel-hatch)"
            :selected-sector-id="selectedSectorId"
            :edit-prize="editPrize"
            :landed-sector-id="landedSectorId"
            :base-rotation-deg="labelDeg"
          />
        </div>
      </div>

      <!-- Stationary upright hub with the RE’ monogram. -->
      <div
        aria-hidden="true"
        class="wheel-hub absolute top-1/2 left-1/2 z-10 flex h-[19%] w-[19%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full"
      >
        <RemeMark
          variant="monogram"
          class="h-[34%] w-auto -translate-x-[1px] text-[var(--wheel-hub-ink)]"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.wheel-pointer {
  transform-origin: 50% 8px;
  filter: drop-shadow(0 1px 2px rgb(31 29 26 / 0.22));
}

/* A flat disc in a ring of the rim's colour. */
.wheel-hub {
  background: var(--wheel-hub-bg);
  box-shadow:
    0 0 0 1px var(--wheel-hub-line),
    0 0 0 4px var(--wheel-band),
    0 0 0 4.75px var(--wheel-hub-line),
    0 2px 8px -2px rgb(31 29 26 / 0.18);
}
</style>
