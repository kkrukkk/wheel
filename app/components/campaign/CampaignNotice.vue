<script setup lang="ts">
import CampaignMessage from './CampaignMessage.vue'
import { campaignBackdrop } from '~/utils/campaignBackdrop'
import CampaignBrand from './CampaignBrand.vue'
import RemeMark from '~/components/brand/RemeMark.vue'
import type { CampaignViewModel } from '~~/shared/constants/presets'

/**
 * A full-page message in the campaign's own preset and frame: a 404, a failed load or a
 * certificate that can no longer be shown. One main action (the slot, or booking by default),
 * then the clinic phone as a text link.
 */
const props = withDefaults(
  defineProps<{
    title: string
    description: string
    presetId?: string
    campaign?: CampaignViewModel | null
    /** Hide the Tilda page's own chrome duplicate: an embed has no header. */
    embedded?: boolean
  }>(),
  {
    presetId: 'brandbook-olive',
    campaign: null,
    embedded: false,
  }
)

defineSlots<{ action?: () => unknown }>()
const preset = computed(() => props.campaign?.presetId ?? props.presetId)
useHead({
  htmlAttrs: { 'data-surface': 'campaign', 'data-preset': preset },
  meta: [{ name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' }],
})
</script>

<template>
  <div class="@container/campaign-host">
    <div
      data-surface="campaign"
      :data-preset="preset"
      v-bind="campaignBackdrop(campaign)"
      class="campaign-page-root @container relative isolate flex flex-col antialiased"
      :class="embedded ? 'campaign-embedded min-h-full' : 'min-h-dvh'"
    >
      <header v-if="!embedded && (!campaign || campaign.showLogo)" class="campaign-header">
        <div class="campaign-header-inner">
          <CampaignBrand v-if="campaign" :campaign="campaign" class="h-6 w-auto @3xl:h-7" />
          <RemeMark v-else variant="wordmark" class="h-6 w-auto @3xl:h-7" />
        </div>
      </header>
      <CampaignMessage :title="title" :description="description">
        <template v-if="$slots.action" #action><slot name="action" /></template>
      </CampaignMessage>
    </div>
  </div>
</template>
