<script setup lang="ts">
import { clinicPhone } from '~~/shared/constants/clinic'
import { typo } from '~~/shared/domain/typography'

const contacts = useRuntimeConfig().public
const phone = clinicPhone(contacts.clinicPhone)
defineProps<{
  title: string
  description: string
  bookingUrl?: string
  preview?: boolean
}>()
defineEmits<{ sqnsClick: [] }>()
</script>

<template>
  <component :is="preview ? 'section' : 'main'" class="campaign-stage">
    <div class="campaign-message">
      <component
        :is="preview ? 'h2' : 'h1'"
        tabindex="-1"
        class="reme-display campaign-headline campaign-headline--long"
      >
        {{ typo(title) }}
      </component>
      <p v-if="description" class="mt-4 text-body text-pretty wrap-anywhere">
        {{ typo(description) }}
      </p>
      <div class="campaign-message-actions mt-7 grid justify-items-center gap-1">
        <slot name="action">
          <a
            :href="bookingUrl || contacts.sqnsBookingUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="campaign-cta"
            @click="$emit('sqnsClick')"
          >
            Записаться
          </a>
        </slot>
        <slot name="secondary" />
        <a :href="phone.href" class="campaign-text-link whitespace-nowrap tabular-nums">
          {{ phone.display }}
        </a>
      </div>
    </div>
  </component>
</template>
