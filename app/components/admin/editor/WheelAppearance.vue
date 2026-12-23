<script setup lang="ts">
import { ChevronDown, Undo2 } from '@lucide/vue'
import MiniWheelIcon from '~/components/wheel/MiniWheelIcon.vue'
import WheelRim from '~/components/wheel/WheelRim.vue'
import { paintSectors, rimOptions, selectedPalette, wheelPalettes } from '~/utils/wheelPalette'
import { getPresetById, type WheelTones } from '~~/shared/constants/presets'
import {
  FEATURED_SECTOR,
  WHEEL,
  WHEEL_TEXT_MODES,
  wheelColors,
  wheelMetal,
  wheelTextModeLabels,
} from '~~/shared/domain/wheel'
import type { CampaignEditorPayload } from '~~/shared/schemas/campaign'

const draft = defineModel<CampaignEditorPayload>({ required: true })
const props = defineProps<{ active: boolean }>()
const activeSectors = computed(() =>
  draft.value.sectors.filter((sector) => sector.status === 'ACTIVE')
)
const palettes = computed(() =>
  wheelPalettes(draft.value.themePreset).map((palette) => {
    const colors = wheelColors(palette.tones, activeSectors.value.length)
    return {
      ...palette,
      swatches: activeSectors.value.map((sector, i) =>
        sector.featured ? FEATURED_SECTOR.swatch : colors[i]!
      ),
    }
  })
)
const selected = computed(
  () => selectedPalette(draft.value.themePreset, activeSectors.value)?.label
)
const rims = computed(() => {
  const { palette } = getPresetById(draft.value.themePreset)
  return rimOptions.map((option) => ({ ...option, metal: wheelMetal(palette, option.value) }))
})
const details = computed(() => {
  const preset = getPresetById(draft.value.themePreset)
  const rim = rimOptions.find((option) => option.value === draft.value.appearance.rimStyle)
  return [
    selected.value === 'По теме'
      ? 'Из темы «' + preset.name + '»'
      : (selected.value ?? 'Свои цвета'),
    rim && rim.value !== preset.rimStyle ? 'Обод «' + rim.label + '»' : null,
    draft.value.appearance.textMode === 'auto'
      ? null
      : 'Подписи ' + wheelTextModeLabels[draft.value.appearance.textMode].toLowerCase(),
  ]
    .filter(Boolean)
    .join(' · ')
})
const original = shallowRef<string[] | null>(null)
const group = ref<HTMLElement | null>(null)

// Leaving the tab, saving or changing theme starts a fresh comparison.
watch([() => props.active, () => draft.value.themePreset, () => draft.value.sectors], () => {
  original.value = null
})
function applyColors(label: string, tones: WheelTones) {
  if (selected.value === label) return
  original.value ??= activeSectors.value.map((sector) => sector.colorHex)
  paintSectors(activeSectors.value, tones)
  if (original.value.every((color, index) => activeSectors.value[index]?.colorHex === color)) {
    original.value = null
  }
}
function undoColors() {
  if (!original.value) return
  activeSectors.value.forEach((sector, i) => (sector.colorHex = original.value![i]!))
  original.value = null
  void nextTick(() => {
    const target =
      group.value?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? group.value
    target?.focus({ preventScroll: true })
  })
}
</script>

<template>
  <section aria-labelledby="wheel-colors" class="border-t border-border pt-3">
    <details class="group">
      <summary class="ui-disclosure">
        <span>
          <span id="wheel-colors" class="block text-data font-medium text-ink">Цвета колеса</span>
          <span class="mt-0.5 block text-label font-normal text-ink-secondary">{{ details }}</span>
        </span>
        <ChevronDown
          aria-hidden="true"
          class="size-4 shrink-0 transition-transform duration-[var(--duration-fast)] group-open:rotate-180"
        />
      </summary>
      <div class="mt-3 space-y-3">
        <button
          v-if="original"
          type="button"
          class="inline-flex min-h-11 items-center gap-1.5 rounded-control text-label font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus dense:min-h-9"
          @click="undoColors"
        >
          <Undo2 aria-hidden="true" class="size-4" />Вернуть цвета
        </button>

        <div
          ref="group"
          role="group"
          aria-labelledby="wheel-colors"
          tabindex="-1"
          class="grid grid-cols-3 gap-2.5 rounded-control @min-[30rem]:grid-cols-6 focus-visible:outline-2 focus-visible:outline-focus"
        >
          <button
            v-for="palette in palettes"
            :key="palette.label"
            type="button"
            :aria-pressed="selected === palette.label"
            class="ui-thumbnail items-center gap-1.5 px-0.5 py-2 text-caption font-medium"
            @click="applyColors(palette.label, palette.tones)"
          >
            <MiniWheelIcon
              :colors="palette.swatches"
              :rim="draft.appearance.rimStyle"
              :preset-id="draft.themePreset"
              class="size-13 max-w-full"
            />
            {{ palette.label }}
          </button>
        </div>

        <div>
          <span id="wheel-rim" class="mb-1.5 block text-label font-medium text-ink-secondary"
            >Обод колеса</span
          >
          <div
            class="grid grid-cols-6 gap-2 @min-[25rem]:grid-cols-12"
            role="group"
            aria-labelledby="wheel-rim"
          >
            <button
              v-for="(rim, index) in rims"
              :key="rim.value"
              type="button"
              class="ui-thumbnail items-center py-1.5 text-caption font-medium"
              :class="index < 3 ? 'col-span-2 @min-[25rem]:col-span-4' : 'col-span-3'"
              :aria-pressed="draft.appearance.rimStyle === rim.value"
              @click="draft.appearance.rimStyle = rim.value"
            >
              <svg
                aria-hidden="true"
                viewBox="170 -3 160 40"
                class="h-8 w-full"
                preserveAspectRatio="xMidYMid slice"
              >
                <WheelRim :rim="rim.value" :metal="rim.metal" :sectors="activeSectors.length" />
                <circle
                  :cx="WHEEL.centre"
                  :cy="WHEEL.centre"
                  :r="WHEEL.disc"
                  fill="var(--color-surface)"
                  :stroke="rim.metal.edge"
                  stroke-width="1.4"
                />
              </svg>
              {{ rim.label }}
            </button>
          </div>
        </div>

        <div>
          <span id="wheel-text" class="mb-1.5 block text-label font-medium text-ink-secondary"
            >Подписи на секторах</span
          >
          <div
            class="ui-segmented grid grid-cols-4"
            role="group"
            aria-labelledby="wheel-text"
            aria-describedby="wheel-text-hint"
          >
            <button
              v-for="mode in WHEEL_TEXT_MODES"
              :key="mode"
              type="button"
              class="px-1"
              :aria-pressed="draft.appearance.textMode === mode"
              @click="draft.appearance.textMode = mode"
            >
              {{ wheelTextModeLabels[mode] }}
            </button>
          </div>
          <p id="wheel-text-hint" class="mt-1.5 text-caption text-ink-muted">
            «Авто» ставит подписи поперёк сектора, а длинные и на колесе от семи подарков — вдоль.
          </p>
        </div>
      </div>
    </details>
  </section>
</template>
