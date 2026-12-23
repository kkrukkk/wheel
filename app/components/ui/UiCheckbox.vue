<script setup lang="ts">
import { Check } from '@lucide/vue'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    disabled?: boolean
    compact?: boolean
    id?: string
  }>(),
  {
    disabled: false,
    compact: false,
    id: undefined,
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const uid = useId()
const boxId = computed(() => props.id || `ui-chk-${uid}`)

function onChange(e: Event) {
  emit('update:modelValue', (e.target as HTMLInputElement).checked)
}
</script>

<template>
  <label
    :for="boxId"
    class="flex cursor-pointer gap-2.5 text-body has-disabled:cursor-not-allowed has-disabled:opacity-50 dense:text-data"
    :class="compact ? 'min-h-11 items-center dense:min-h-9' : 'min-h-11 items-start py-1'"
  >
    <span
      class="relative flex size-[18px] shrink-0 items-center justify-center"
      :class="compact ? '' : 'mt-0.5'"
    >
      <input
        :id="boxId"
        :checked="modelValue"
        type="checkbox"
        :disabled="disabled"
        class="peer absolute inset-0 size-full cursor-inherit opacity-0"
        @change="onChange"
      />
      <span
        class="pointer-events-none flex size-[18px] items-center justify-center rounded-sm border border-control-border bg-surface text-accent-ink transition-colors duration-[var(--duration-fast)] peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus"
      >
        <Check
          aria-hidden="true"
          class="size-3 transition-opacity duration-[var(--duration-instant)]"
          :class="modelValue ? 'opacity-100' : 'opacity-0'"
        />
      </span>
    </span>
    <span class="min-w-0 flex-1">
      <slot />
    </span>
  </label>
</template>
