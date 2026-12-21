<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import UiButton from '~/components/ui/UiButton.vue'
const props = defineProps<{ total: number; totalPages: number }>()
const page = defineModel<number>({ required: true })
const status = ref<HTMLElement | null>(null)

/** The pressed button may turn inactive on the first or last page: keep focus on the list. */
function go(delta: number) {
  // With a parent v-model the new value reaches page.value only after the parent re-renders.
  const next = Math.min(props.totalPages, Math.max(1, page.value + delta))
  page.value = next
  if (next === 1 || next === props.totalPages) void nextTick(() => status.value?.focus())
}
</script>

<template>
  <div
    v-if="totalPages > 1"
    class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-label"
  >
    <span
      ref="status"
      tabindex="-1"
      role="status"
      class="rounded-sm text-ink-secondary tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      Страница {{ page }} из {{ totalPages }} (всего {{ total }})
    </span>
    <div class="flex items-center gap-2">
      <UiButton variant="secondary" :disabled="page <= 1" @click="go(-1)">
        <ChevronLeft aria-hidden="true" class="size-4" />
        <span>Назад</span>
      </UiButton>
      <UiButton variant="secondary" :disabled="page >= totalPages" @click="go(1)">
        <span>Вперёд</span>
        <ChevronRight aria-hidden="true" class="size-4" />
      </UiButton>
    </div>
  </div>
</template>
