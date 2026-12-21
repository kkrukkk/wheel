<script setup lang="ts">
import { ChevronDown, Undo2 } from '@lucide/vue'
import MiniWheelIcon from '~/components/wheel/MiniWheelIcon.vue'
import {
  paintSectors,
  paletteColor,
  rimOptions,
  selectedPalette,
  wheelPalettes,
} from '~/utils/wheelPalette'
import { getPresetById } from '~~/shared/constants/presets'
import { FEATURED_SECTOR, wheelRimTones } from '~~/shared/domain/wheel'
import type { CampaignEditorPayload } from '~~/shared/schemas/campaign'

const draft = defineModel<CampaignEditorPayload>({ required: true })
const props = defineProps<{ active: boolean }>()
const activeSectors = computed(() =>
  draft.value.sectors.filter((sector) => sector.status === 'ACTIVE')
)
const palettes = computed(() =>
  wheelPalettes(draft.value.themePreset).map((palette) => ({
    ...palette,
    swatches: activeSectors.value.map((sector, i) =>
      sector.featured ? FEATURED_SECTOR.swatch : paletteColor(palette.colors, i)
    ),
  }))
)
const selected = computed(
  () => selectedPalette(draft.value.themePreset, activeSectors.value)?.label
)
const details = computed(() => {
  const preset = getPresetById(draft.value.themePreset)
  const rim = rimOptions.find((option) => option.value === draft.value.appearance.rimStyle)
  return [
    selected.value === 'По теме'
      ? 'Из темы «' + preset.name + '»'
      : (selected.value ?? 'Свои цвета'),
    rim && rim.value !== preset.rimStyle ? 'Обод «' + rim.label + '»' : null,
    draft.value.appearance.textMode !== 'auto' &&
      textModeOptions.find((option) => option.value === draft.value.appearance.textMode)?.label,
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
function applyColors(label: string, colors: string[]) {
  if (selected.value === label) return
  original.value ??= activeSectors.value.map((sector) => sector.colorHex)
  paintSectors(activeSectors.value, colors)
  if (original.value.every((color, index) => activeSectors.value[index]?.colorHex === color)) {
    original.value = null
  }
}
function undoColors() {
  if (!original.value) return
  paintSectors(activeSectors.value, original.value)
  original.value = null
  void nextTick(() => {
    const target =
      group.value?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? group.value
    target?.focus({ preventScroll: true })
  })
}
const textModeOptions = [
  { value: 'auto', label: 'Авто' },
  { value: 'tangential', label: 'По дуге' },
  { value: 'radial', label: 'По радиусу' },
] as const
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
            @click="applyColors(palette.label, palette.colors)"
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
          <div class="ui-segmented grid grid-cols-3" role="group" aria-labelledby="wheel-rim">
            <button
              v-for="rim in rimOptions"
              :key="rim.value"
              type="button"
              :aria-pressed="draft.appearance.rimStyle === rim.value"
              @click="draft.appearance.rimStyle = rim.value"
            >
              <span
                aria-hidden="true"
                class="size-3 shrink-0 rounded-full ring-1 ring-ink/15"
                :style="{ backgroundColor: wheelRimTones(rim.value, draft.themePreset).band }"
              />
              {{ rim.label }}
            </button>
          </div>
        </div>
        <div>
          <span id="wheel-text-mode" class="mb-1.5 block text-label font-medium text-ink-secondary">
            Подписи на колесе
          </span>
          <div class="ui-segmented grid grid-cols-3" role="group" aria-labelledby="wheel-text-mode">
            <button
              v-for="opt in textModeOptions"
              :key="opt.value"
              type="button"
              :aria-pressed="(draft.appearance.textMode ?? 'auto') === opt.value"
              @click="draft.appearance.textMode = opt.value"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>
      </div>
    </details>
  </section>
</template>
