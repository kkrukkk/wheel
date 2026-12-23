<script setup lang="ts">
import { Disc3, Grid3x3, Mail } from '@lucide/vue'
import { mechanics, mechanicLabels, type Mechanic } from '~~/shared/domain/mechanic'

const icons = { wheel: Disc3, envelope: Mail, scratch: Grid3x3 }
const value = defineModel<Mechanic>({ required: true })
</script>
<template>
  <fieldset class="min-w-0">
    <legend class="mb-1.5 text-label font-medium text-ink-secondary">Механика</legend>
    <div class="ui-segmented @container/mechanic grid grid-cols-[repeat(3,auto)]">
      <button
        v-for="item in mechanics"
        :key="item"
        type="button"
        :aria-pressed="value === item"
        class="group/mode gap-1.5 px-1 py-2 whitespace-nowrap @max-[22rem]/mechanic:flex-col"
        @click="value = item"
      >
        <component
          :is="icons[item]"
          aria-hidden="true"
          class="size-4 shrink-0 motion-safe:transition-transform"
          :class="
            item === 'wheel'
              ? 'motion-safe:group-hover/mode:rotate-45'
              : 'motion-safe:group-hover/mode:-rotate-12'
          "
        />
        {{ mechanicLabels[item] }}
      </button>
    </div>
  </fieldset>
</template>
