<script setup lang="ts">
import { getPresetById, type PresetId, type WheelRimStyle } from '~~/shared/constants/presets'
import {
  findBackdrop,
  backdropPath,
  MANAGED_UPLOAD_PATH,
  presetBackdrop,
} from '~~/shared/constants/campaign-art'
import GiftPaper from '~/components/campaign/GiftPaper.vue'
import MiniWheelIcon from '~/components/wheel/MiniWheelIcon.vue'
const props = defineProps<{
  mechanic?: import('~~/shared/domain/mechanic').Mechanic
  presetId: PresetId
  rim?: WheelRimStyle
  background?: string | null
  colors?: string[]
}>()
const preset = computed(() => getPresetById(props.presetId))
const picture = computed(() =>
  props.background === undefined ? presetBackdrop(props.presetId) : findBackdrop(props.background)
)
const source = computed(() => {
  if (picture.value) return backdropPath(picture.value.id, 'thumb')
  if (props.background && MANAGED_UPLOAD_PATH.test(props.background)) return props.background
  return undefined
})
</script>
<template>
  <span
    aria-hidden="true"
    class="@container relative isolate block shrink-0 overflow-hidden"
    :style="{ backgroundColor: preset.swatches[0] }"
  >
    <img
      v-if="source"
      :src="source"
      alt=""
      loading="lazy"
      decoding="async"
      class="absolute inset-0 h-full w-full object-cover"
      :style="{ objectPosition: picture?.position || 'center' }"
    />
    <span
      v-if="mechanic && mechanic !== 'wheel'"
      class="absolute left-1/2 top-1/2 w-[69%] -translate-x-1/2 -translate-y-1/2 -rotate-6"
    >
      <GiftPaper :mechanic="mechanic" :preset="presetId" />
    </span>
    <MiniWheelIcon
      v-else
      :rim="rim ?? preset.rimStyle"
      :preset-id="presetId"
      :colors="colors?.length ? colors : preset.wedgePalette"
      class="campaign-cover-wheel absolute top-1/2 w-auto -translate-y-1/2 rounded-full shadow-sm"
    />
  </span>
</template>

<style scoped>
/* Keep the same cropped rim in the picker, campaign list and publication comparison. */
.campaign-cover-wheel {
  inset-inline-end: -10%;
  block-size: 118%;
}
</style>
