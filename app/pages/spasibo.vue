<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import CampaignNotice from '~/components/campaign/CampaignNotice.vue'
import FriendInvite from '~/components/campaign/FriendInvite.vue'

definePageMeta({ layout: false })

const contacts = useRuntimeConfig().public
const { c } = useRoute().query
const { data } = await useFetch('/api/public/after-visit', {
  query: { c: typeof c === 'string' ? c : '' },
})
// The visit is over: without the links the page still thanks, books and gives the phone.
const reviews = computed(() => data.value?.reviews ?? [])
const campaign = computed(() => data.value?.campaign ?? null)

useSeoMeta({ title: 'Спасибо за визит — Re’Me Clinic', robots: 'noindex, nofollow' })
</script>

<template>
  <CampaignNotice
    :campaign="campaign"
    title="Спасибо за визит"
    :description="
      reviews.length
        ? 'Расскажите, как всё прошло. Ваш отзыв поможет тем, кто выбирает клинику.'
        : 'Будем рады видеть вас снова.'
    "
  >
    <template #action>
      <div v-if="reviews.length" class="campaign-places grid w-full gap-2">
        <a
          v-for="place in reviews"
          :key="place.key"
          :href="place.url"
          target="_blank"
          rel="noopener noreferrer"
          class="campaign-cta campaign-bot"
        >
          {{ place.label }}
          <ArrowUpRight aria-hidden="true" class="ms-auto size-5" />
        </a>
      </div>
      <a
        :href="data?.bookingUrl || contacts.sqnsBookingUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="campaign-cta"
        :class="{ 'campaign-quiet mt-4': reviews.length }"
      >
        Записаться снова
      </a>
      <FriendInvite v-if="campaign?.open" :slug="campaign.slug" :title="campaign.headline" />
    </template>
  </CampaignNotice>
</template>
