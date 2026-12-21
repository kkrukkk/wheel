<script setup lang="ts">
import type { CampaignViewModel } from '~~/shared/constants/presets'
import CampaignDocumentLink from './CampaignDocumentLink.vue'
import { isSafeHttpUrl } from '~~/shared/domain/sqns'
import { typo } from '~~/shared/domain/typography'

// The certificate's own restrictions (age, validity, stacking) live on the certificate card.
defineProps<{ terms: CampaignViewModel }>()
</script>
<template>
  <p v-if="terms.rulesSummaryText">{{ typo(terms.rulesSummaryText) }}</p>
  <p v-if="terms.organizerLegalLine">{{ typo(terms.organizerLegalLine) }}</p>
  <CampaignDocumentLink
    v-if="terms.rulesUrl && isSafeHttpUrl(terms.rulesUrl)"
    kind="rules"
    :campaign="terms"
    :href="terms.rulesUrl"
    class="inline-flex min-h-11 items-center underline underline-offset-4"
    >Правила акции</CampaignDocumentLink
  >
</template>
