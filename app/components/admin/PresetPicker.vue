<script setup lang="ts">
import { availablePresets, getPresetById, type PresetId } from '~~/shared/constants/presets'
import CampaignCover from './CampaignCover.vue'
defineProps<{ mechanic?: import('~~/shared/domain/mechanic').Mechanic }>()
const value = defineModel<PresetId>({ required: true })
// Keep the saved theme available while trying others, including after loading an old version.
const savedTheme = ref(value.value)
watch(value, (id) => {
  if (getPresetById(id).retired) savedTheme.value = id
})
const presets = computed(() => availablePresets(savedTheme.value))
</script>
<template>
  <div class="@container">
    <div
      class="grid grid-cols-2 gap-2 @min-[30rem]:grid-cols-3 @min-[30rem]:gap-2.5"
      role="group"
      aria-label="Оформление акции"
    >
      <button
        v-for="preset in presets"
        :key="preset.id"
        type="button"
        :aria-pressed="value === preset.id"
        :title="preset.subtitle"
        class="ui-thumbnail after:left-2"
        @click="value = preset.id"
      >
        <CampaignCover
          :mechanic="mechanic"
          :preset-id="preset.id"
          class="h-[clamp(2.75rem,7svh,4rem)] w-full @min-[30rem]:h-20"
        />
        <span
          class="flex w-full flex-1 items-center bg-canvas/60 px-2 py-1 text-label text-balance @min-[30rem]:py-1.5"
          >{{ preset.name }}</span
        >
      </button>
    </div>
  </div>
</template>
