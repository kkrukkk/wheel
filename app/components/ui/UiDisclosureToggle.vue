<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'

/** Opens and closes an optional block of settings that follows it (the panel with `controls` id). */
defineProps<{ label: string; controls: string }>()
const open = defineModel<boolean>('open', { required: true })
</script>

<template>
  <button
    type="button"
    class="ui-disclosure"
    :aria-expanded="open"
    :aria-controls="controls"
    @click="open = !open"
  >
    {{ label }}
    <ChevronDown
      class="size-4 shrink-0 transition-transform"
      :class="{ 'rotate-180': open }"
      aria-hidden="true"
    />
  </button>
</template>
