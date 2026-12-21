<script setup lang="ts">
import type { CampaignEditorPayload } from '~~/shared/schemas/campaign'
import { campaignChanges } from '~~/shared/domain/campaign-changes'
import CampaignCover from '../CampaignCover.vue'
import { mechanicLabels } from '~~/shared/domain/mechanic'
import { getPresetById } from '~~/shared/constants/presets'
import { findBackdrop } from '~~/shared/constants/campaign-art'
import { sectorSwatch } from '~~/shared/domain/wheel'
import { selectedPalette, rimOptions } from '~/utils/wheelPalette'

const props = defineProps<{
  before: CampaignEditorPayload
  after: CampaignEditorPayload
  beforeLabel: string
  afterLabel: string
}>()
function styleSummary(draft: CampaignEditorPayload, label: string) {
  const { backgroundImagePath, rimStyle, mechanic } = draft.appearance
  const active = draft.sectors.filter((sector) => sector.status === 'ACTIVE')
  const backdrop = backgroundImagePath
    ? (findBackdrop(backgroundImagePath)?.name ?? 'Свой фон')
    : 'Без фона'
  const palette = selectedPalette(draft.themePreset, active)?.label ?? 'Свои цвета'
  const rim = rimOptions.find((option) => option.value === rimStyle)?.label
  return {
    label,
    presetId: draft.themePreset,
    title: getPresetById(draft.themePreset).name,
    background: backgroundImagePath ?? null,
    rimStyle,
    colors: active.map(sectorSwatch),
    mechanic,
    details: (mechanic === 'wheel'
      ? [backdrop, palette, rim]
      : [mechanicLabels[mechanic], backdrop]
    ).join(' · '),
  }
}
const styles = computed(() => [
  styleSummary(props.before, props.beforeLabel),
  styleSummary(props.after, props.afterLabel),
])
const entries = computed(() => campaignChanges(props.before, props.after))
</script>
<template>
  <ul v-if="entries.length" class="divide-y divide-border text-body wrap-anywhere">
    <li v-for="(entry, i) of entries" :key="i" class="py-2">
      <div
        v-if="entry.artwork"
        class="grid grid-cols-2 gap-3 py-1"
        role="group"
        :aria-label="entry.label"
      >
        <figure v-for="style in styles" :key="style.label" class="min-w-0">
          <p class="mb-1.5 text-label font-medium text-ink-secondary">{{ style.label }}</p>
          <CampaignCover
            :mechanic="style.mechanic"
            :preset-id="style.presetId"
            :rim="style.rimStyle"
            :background="style.background"
            :colors="style.colors"
            class="aspect-[7/4] rounded-control border border-ink/10"
          />
          <figcaption class="mt-1.5 text-label text-ink-secondary">
            <strong class="block font-medium text-ink">{{ style.title }}</strong>
            {{ style.details }}
          </figcaption>
        </figure>
      </div>
      <p v-else class="font-medium text-ink">{{ entry.label }}</p>
      <p v-if="entry.to" class="text-ink-secondary">
        <template v-if="entry.from">{{ entry.from }} → </template>{{ entry.to }}
      </p>
    </li>
  </ul>
  <p v-else class="py-2 text-body text-ink-secondary">Настройки совпадают.</p>
</template>
