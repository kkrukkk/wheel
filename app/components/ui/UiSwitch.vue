<script setup lang="ts">
import { typo } from '~~/shared/domain/typography'
import { SwitchRoot, SwitchThumb } from 'reka-ui'

const props = withDefaults(
  defineProps<{
    modelValue: boolean
    label?: string
    /** Name for a switch without a visible label, e.g. in a table row. */
    ariaLabel?: string
    description?: string
    disabled?: boolean
    id?: string
  }>(),
  {
    label: undefined,
    ariaLabel: undefined,
    description: undefined,
    disabled: false,
    id: undefined,
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()

const uid = useId()
const switchId = computed(() => props.id || `ui-sw-${uid}`)

function handleUpdate(val: boolean) {
  emit('update:modelValue', val)
}
</script>

<template>
  <div class="group/switch flex min-h-11 items-center justify-between gap-4">
    <label
      v-if="label || $slots.default"
      :for="switchId"
      class="min-w-0 flex-1 cursor-pointer select-none group-has-disabled/switch:cursor-not-allowed group-has-disabled/switch:opacity-60"
    >
      <span class="block text-body font-medium text-balance text-ink dense:text-data">
        <slot>{{ label }}</slot>
      </span>
      <span
        v-if="description"
        :id="`${switchId}-description`"
        class="mt-0.5 block text-label text-ink-muted"
      >
        {{ typo(description) }}
      </span>
    </label>

    <!-- Supply the known label so Reka need not read innerText and force layout on mount. -->
    <SwitchRoot
      :id="switchId"
      :model-value="modelValue"
      :disabled="disabled"
      :aria-label="label || ariaLabel"
      :aria-describedby="description ? `${switchId}-description` : undefined"
      class="group inline-flex size-11 shrink-0 cursor-pointer items-center rounded-control focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
      @update:model-value="handleUpdate"
    >
      <span
        class="flex h-6 w-full items-center rounded-full border transition-colors duration-[var(--duration-fast)] group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-focus"
        :class="modelValue ? 'border-accent bg-accent' : 'border-track-border bg-track'"
      >
        <SwitchThumb
          class="pointer-events-none block size-[18px] rounded-full transition-[transform,background-color] duration-[var(--duration-fast)] motion-reduce:transition-colors"
          :class="
            modelValue ? 'translate-x-[22px] bg-thumb shadow-xs' : 'translate-x-0.5 bg-track-border'
          "
        />
      </span>
    </SwitchRoot>
  </div>
</template>
