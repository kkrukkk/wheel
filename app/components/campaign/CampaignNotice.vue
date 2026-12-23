<script setup lang="ts">
import CampaignMessage from './CampaignMessage.vue'
import { campaignTheme } from '~/utils/campaignTheme'
import CampaignBrand from './CampaignBrand.vue'
import RemeMark from '~/components/brand/RemeMark.vue'
import { backdropPath, presetBackdrop } from '~~/shared/constants/campaign-art'
import { getPresetById, type CampaignViewModel } from '~~/shared/constants/presets'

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
    presetId: undefined,
    campaign: null,
    embedded: false,
  }
)

defineSlots<{ action?: () => unknown }>()
/** A page without a campaign wears the clinic's own theme with its photograph. */
const clinicPreset = getPresetById(null).id
const clinicLook = {
  presetId: clinicPreset,
  backgroundImagePath: backdropPath(presetBackdrop(clinicPreset).id),
  headerStyle: 'plain' as const,
}
const theme = computed(() =>
  campaignTheme(props.campaign ?? (props.presetId ? null : clinicLook), props.presetId)
)
useCampaignDocument(theme)
</script>

<template>
  <div class="@container/campaign-host">
    <div
      v-bind="theme"
      class="campaign-page-root antialiased"
      :class="embedded ? 'campaign-embedded min-h-full' : 'min-h-dvh'"
    >
      <header v-if="!embedded && (!campaign || campaign.showLogo)" class="campaign-header">
        <CampaignBrand v-if="campaign" :campaign="campaign" class="campaign-brand" />
        <RemeMark v-else variant="wordmark" class="campaign-brand" />
      </header>
      <CampaignMessage :title="title" :description="description">
        <template v-if="$slots.action" #action><slot name="action" /></template>
      </CampaignMessage>
    </div>
  </div>
</template>
