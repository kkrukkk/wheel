<script setup lang="ts">
import type { Component } from 'vue'
import { CloudOff, Inbox } from '@lucide/vue'
import { typo } from '~~/shared/domain/typography'

withDefaults(
  defineProps<{
    title: string
    description?: string
    icon?: Component
    tone?: 'neutral' | 'danger'
  }>(),
  {
    description: undefined,
    icon: undefined,
    tone: 'neutral',
  }
)
</script>

<template>
  <div
    class="flex flex-col items-center justify-center px-5 py-9 text-center"
    :class="tone === 'danger' ? 'text-status-danger' : 'text-ink-muted'"
  >
    <component
      :is="icon || (tone === 'danger' ? CloudOff : Inbox)"
      aria-hidden="true"
      class="size-6"
    />
    <h3 class="mt-3 text-balance text-body font-semibold text-ink">{{ typo(title) }}</h3>
    <p v-if="description" class="mt-1 max-w-md text-pretty text-data text-ink-secondary">
      {{ typo(description) }}
    </p>
    <div
      v-if="$slots.action || $slots.default"
      class="mt-4 flex flex-wrap items-center justify-center gap-2"
    >
      <slot name="action">
        <slot />
      </slot>
    </div>
  </div>
</template>
