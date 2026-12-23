<script setup lang="ts">
import RemeMark from '~/components/brand/RemeMark.vue'
import { HOLIDAY_LOGO, MANAGED_UPLOAD_PATH } from '~~/shared/constants/campaign-art'
import type { CampaignViewModel } from '~~/shared/constants/presets'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ campaign: CampaignViewModel }>()
const holidayInk = useId()
const uploaded = computed(() => {
  const path = props.campaign.logoImagePath
  return path && MANAGED_UPLOAD_PATH.test(path) ? path : undefined
})
</script>

<template>
  <img
    v-if="uploaded"
    v-bind="$attrs"
    :src="uploaded"
    alt="Re’Me Clinic"
    class="max-w-full object-contain object-left"
  />
  <!-- The artwork is 660 × 257. Its letterforms occupy the middle 168 px.
       Reserve the full width while aligning the text with the regular vector wordmark. -->
  <span
    v-else-if="campaign.presetId === 'new-year-fir'"
    v-bind="$attrs"
    class="holiday-wordmark relative inline-block shrink-0"
  >
    <!-- Render the original neutral ink in ivory on fir green. Preserve the red trim. -->
    <svg width="0" height="0" class="absolute" aria-hidden="true">
      <filter :id="holidayInk" color-interpolation-filters="sRGB">
        <feColorMatrix values="0 0 0 0 1  -1.22 1.22 0 0 .97  -1.17 0 1.17 0 .92  0 0 0 1 0" />
      </filter>
    </svg>
    <img
      :src="HOLIDAY_LOGO"
      :style="{ filter: campaign.headerStyle === 'button' ? undefined : `url(#${holidayInk})` }"
      alt="Re’Me Clinic"
      width="660"
      height="257"
      class="absolute top-1/2 left-0 w-full -translate-y-1/2"
    />
  </span>
  <RemeMark v-else v-bind="$attrs" variant="wordmark" />
</template>
<style scoped>
.holiday-wordmark {
  aspect-ratio: 660 / 168;
  margin-inline-start: -0.375em;
}
</style>
