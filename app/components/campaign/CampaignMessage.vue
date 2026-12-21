<script setup lang="ts">
import { ArrowUpRight, CalendarClock, CheckCircle2, Gift, PauseCircle, Wrench } from '@lucide/vue'
import { clinicPhone } from '~~/shared/constants/clinic'
import { typo } from '~~/shared/domain/typography'

const contacts = useRuntimeConfig().public
const phone = clinicPhone(contacts.clinicPhone)
const props = defineProps<{
  title: string
  description: string
  bookingUrl?: string
  preview?: boolean
  state?: 'prestart' | 'paused' | 'exhausted' | 'ended' | 'already-participated' | 'maintenance'
}>()
defineEmits<{ sqnsClick: [] }>()

const stateIcon = computed(() => {
  switch (props.state) {
    case 'prestart':
      return CalendarClock
    case 'paused':
      return PauseCircle
    case 'exhausted':
      return Gift
    case 'ended':
      return CheckCircle2
    case 'maintenance':
      return Wrench
    default:
      return null
  }
})
</script>

<template>
  <component :is="preview ? 'section' : 'main'" class="campaign-message">
    <div class="message-panel">
      <div
        v-if="stateIcon"
        aria-hidden="true"
        class="mb-4 inline-flex size-10 items-center justify-center rounded-full border border-[var(--cmp-cert-face-border)] text-[var(--cmp-cert-face-accent)]"
      >
        <component :is="stateIcon" class="size-5" :stroke-width="1.5" />
      </div>
      <component
        :is="preview ? 'h2' : 'h1'"
        tabindex="-1"
        class="reme-display text-title-lg leading-[1.08] tracking-tight text-balance wrap-anywhere focus:outline-none"
      >
        {{ typo(title) }}
      </component>
      <p v-if="description" class="mt-4 text-body leading-[1.4] text-pretty wrap-anywhere">
        {{ typo(description) }}
      </p>
      <div class="mt-6 flex flex-col items-stretch gap-1 text-center">
        <slot name="action">
          <a
            :href="bookingUrl || contacts.sqnsBookingUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="campaign-cta"
            @click="$emit('sqnsClick')"
          >
            Записаться <ArrowUpRight class="size-4 shrink-0" aria-hidden="true" />
          </a>
        </slot>
        <slot name="secondary" />
        <a
          :href="phone.href"
          class="campaign-text-link mx-auto text-data font-semibold whitespace-nowrap tabular-nums no-underline hover:underline"
        >
          {{ phone.display }}
        </a>
      </div>
    </div>
  </component>
</template>

<style scoped>
.campaign-message {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  padding: 2.5rem var(--cmp-gutter);
}
.message-panel {
  --cmp-ink: var(--cmp-cert-face-ink);
  --cmp-cta-bg: var(--cmp-cert-stub-bg);
  --cmp-cta-bg-hover: color-mix(in srgb, var(--cmp-cta-bg) 85%, black);
  --cmp-cta-ink: var(--cmp-cert-face-bg);
  --surface-focus: var(--cmp-ink);
  width: min(100%, var(--cmp-message-width));
  margin-inline: auto;
  padding: clamp(1.625rem, 4cqw, 2.5rem) clamp(1.375rem, 4cqw, 2.5rem)
    clamp(0.875rem, 2.5cqw, 1.625rem);
  color: var(--cmp-ink);
  background: var(--cmp-cert-face-bg);
  border-radius: var(--radius-card-token);
  box-shadow: var(--shadow-certificate);
}
@container campaign-page (width < 32rem) {
  .campaign-message {
    justify-content: flex-start;
    padding-block-start: var(--stage-top);
  }
}
@container campaign-page (min-width: 56rem) {
  .message-panel :is(h1, h2) {
    font-size: 2.5rem;
  }
  .message-panel p {
    font-size: var(--text-section);
  }
}
</style>
