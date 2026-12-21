<script setup lang="ts">
import { previewDraw } from '~/utils/campaignPreview'
import CampaignPage from '~/components/campaign/CampaignPage.vue'
import type {
  CampaignViewModel,
  EntitlementStatus,
  PublicScreenState,
} from '~~/shared/constants/presets'

export type PreviewViewport = 'desktop' | 'iphone' | '360'

const props = withDefaults(
  defineProps<{
    campaign: CampaignViewModel
    viewport: PreviewViewport
    screenState: PublicScreenState
    resultStatus?: EntitlementStatus
    wonSectorId?: string | null

    selectedSectorId?: string | null
    editPrize?: (id: string) => void
  }>(),
  {
    resultStatus: 'ISSUED',
    wonSectorId: null,

    selectedSectorId: null,
    editPrize: undefined,
  }
)

const contactOpen = defineModel<boolean>('contactOpen', { default: false })
const emit = defineEmits<{
  spinComplete: [payload: { sectorId: string }]
}>()

const hostRef = ref<HTMLElement | null>(null)
const scrollRegion = ref<HTMLElement | null>(null)
const hostWidth = ref(840)
const hostHeight = ref(680)
const campaignRef = ref<InstanceType<typeof CampaignPage> | null>(null)

let observer: ResizeObserver | null = null
onMounted(() => {
  if (!hostRef.value || typeof ResizeObserver === 'undefined') return
  const rect = hostRef.value.getBoundingClientRect()
  if (rect.width > 0) hostWidth.value = rect.width
  if (rect.height > 0) hostHeight.value = rect.height
  observer = new ResizeObserver((entries) => {
    const cr = entries[0]?.contentRect
    if (cr && cr.width > 0) hostWidth.value = cr.width
    if (cr && cr.height > 0) hostHeight.value = cr.height
  })
  observer.observe(hostRef.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
})

const devices = {
  desktop: { width: 1440, height: 900 },
  iphone: { width: 390, height: 844 },
  '360': { width: 360, height: 640 },
}
const frame = computed(() => devices[props.viewport])
const pageHeight = computed(() => frame.value.height)
const scale = computed(() =>
  Math.min(1, hostWidth.value / frame.value.width, hostHeight.value / frame.value.height)
)

watch(
  [contactOpen, () => props.campaign.pageLayout, () => props.screenState, () => props.viewport],
  () => {
    if (scrollRegion.value) scrollRegion.value.scrollTop = 0
  },
  { flush: 'post' }
)

// Reset a running test if its scenario or eligible wheel changes, keeping the chosen scale.
const turn = ref(0)
const previewKey = computed(() =>
  [
    turn.value,
    props.campaign.mechanic,
    props.campaign.pageLayout,
    props.campaign.allowRespin,
    props.campaign.giftMethod,
    props.campaign.botPhoneRequired,
    ...props.campaign.sectors.filter((s) => !s.isDepleted).map((s) => s.id),
  ].join(':')
)
defineExpose({
  resetTest: () => {
    turn.value++
  },
  triggerTestSpin: () => campaignRef.value?.triggerTestSpin(),
})
</script>

<template>
  <div ref="hostRef" class="flex h-full min-h-0 w-full overflow-hidden">
    <div
      class="relative m-auto shrink-0 overflow-hidden rounded-card ring-1 ring-border bg-surface shadow-sm"
      :style="{ width: frame.width * scale + 'px', height: pageHeight * scale + 'px' }"
    >
      <div
        class="device-screen @container/campaign-host absolute left-0 top-0 origin-top-left"
        :style="{
          width: frame.width + 'px',
          height: pageHeight + 'px',
          transform: 'scale(' + scale + ')',
          '--preview-min-target': 25 / scale + 'px',
        }"
      >
        <div
          ref="scrollRegion"
          class="overflow-x-hidden overflow-y-auto overscroll-contain"
          :style="{ height: pageHeight + 'px', '--campaign-viewport-height': pageHeight + 'px' }"
        >
          <CampaignPage
            :key="previewKey"
            ref="campaignRef"
            v-model:contact-open="contactOpen"
            :style="{ minHeight: `${pageHeight}px` }"
            :campaign="campaign"
            mode="preview"
            :screen-state="screenState"
            :result-status="resultStatus"
            :won-sector-id="wonSectorId"
            :preview-draw="previewDraw"
            :selected-sector-id="selectedSectorId"
            :edit-prize="editPrize"
            @spin-complete="emit('spinComplete', $event)"
          />
        </div>
      </div>
    </div>
  </div>
</template>
