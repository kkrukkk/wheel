<script setup lang="ts">
import { getPresetById, type PresetId, type WheelRimStyle } from '~~/shared/constants/presets'
import {
  findBackdrop,
  backdropThumbnail,
  MANAGED_UPLOAD_PATH,
  presetBackdrop,
} from '~~/shared/constants/campaign-art'
import { wheelColors } from '~~/shared/domain/wheel'
import GiftPaper from '~/components/campaign/GiftPaper.vue'
import ScratchCard from '~/components/campaign/ScratchCard.vue'
import TicketPicture from '~/components/campaign/TicketPicture.vue'
import MiniWheelIcon from '~/components/wheel/MiniWheelIcon.vue'
const props = defineProps<{
  mechanic?: import('~~/shared/domain/mechanic').Mechanic
  presetId: PresetId
  rim?: WheelRimStyle
  background?: string | null
  colors?: string[]
}>()
const preset = computed(() => getPresetById(props.presetId))
const picture = computed(() => {
  const backdrop =
    props.background === undefined ? presetBackdrop(props.presetId) : findBackdrop(props.background)
  if (backdrop) return backdropThumbnail(backdrop)
  if (props.background && MANAGED_UPLOAD_PATH.test(props.background))
    return { src: props.background }
  return null
})
</script>
<template>
  <span
    aria-hidden="true"
    class="campaign-cover relative isolate block shrink-0 overflow-hidden"
    :style="{ backgroundColor: preset.palette.block }"
  >
    <img
      v-if="picture"
      v-bind="picture"
      alt=""
      loading="lazy"
      decoding="async"
      class="absolute inset-0 h-full w-full object-cover"
    />
    <span
      v-if="mechanic === 'envelope'"
      class="campaign-cover-paper absolute top-1/2 -translate-1/2 -rotate-6"
    >
      <GiftPaper :preset="presetId" />
    </span>
    <span
      v-else-if="mechanic === 'scratch'"
      class="campaign-cover-wheel absolute top-1/2 aspect-square -translate-1/2"
    >
      <ScratchCard still :preset="presetId" />
    </span>
    <span
      v-else-if="mechanic === 'invite' || mechanic === 'quiz'"
      class="campaign-cover-wheel absolute top-1/2 -translate-1/2"
    >
      <TicketPicture :preset="presetId" :asking="mechanic === 'quiz'" />
    </span>
    <MiniWheelIcon
      v-else
      :rim="rim ?? preset.rimStyle"
      :preset-id="presetId"
      :colors="colors?.length ? colors : wheelColors(preset.wheel, 6)"
      class="campaign-cover-wheel absolute top-1/2 w-auto -translate-1/2 rounded-full shadow-sm"
    />
  </span>
</template>

<style scoped>
.campaign-cover {
  container-type: size;
}
.campaign-cover-wheel,
.campaign-cover-paper {
  left: 50%;
}
.campaign-cover-wheel {
  block-size: 82%;
}
.campaign-cover-paper {
  width: min(70cqw, 106cqh);
  container-type: inline-size;
}
@container (aspect-ratio > 1.6) {
  .campaign-cover-wheel,
  .campaign-cover-paper {
    left: 44%;
  }
}
</style>
