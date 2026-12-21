<script setup lang="ts">
import { typo } from '~~/shared/domain/typography'
import { ChevronDown } from '@lucide/vue'

interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    modelValue: string
    options: SelectOption[]
    label?: string
    ariaLabel?: string
    optionalLabel?: string
    hint?: string
    error?: string | null
    required?: boolean
    disabled?: boolean
    id?: string
  }>(),
  {
    label: undefined,
    ariaLabel: undefined,
    optionalLabel: undefined,
    hint: undefined,
    error: null,
    required: false,
    disabled: false,
    id: undefined,
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const uid = useId()
const selectId = computed(() => props.id || `ui-sel-${uid}`)
const msgId = computed(() => `${selectId.value}-msg`)

function onChange(e: Event) {
  emit('update:modelValue', (e.target as HTMLSelectElement).value)
}
</script>

<template>
  <div class="w-full">
    <label
      v-if="label"
      :for="selectId"
      class="mb-1.5 flex items-baseline justify-between gap-2 text-label font-medium text-ink-secondary"
    >
      <span>
        {{ label }}
        <span v-if="required" class="text-accent">*</span>
      </span>
      <span v-if="optionalLabel" class="text-caption font-normal text-ink-muted">
        {{ optionalLabel }}
      </span>
    </label>
    <div class="relative">
      <select
        :id="selectId"
        :value="modelValue"
        :disabled="disabled"
        :required="required"
        :aria-label="label ? undefined : ariaLabel"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="error || hint ? msgId : undefined"
        class="ui-field ui-select block w-full truncate appearance-none pr-9 pl-3 h-target dense:h-9"
        @change="onChange"
      >
        <option v-for="opt in options" :key="opt.value" :value="opt.value" :disabled="opt.disabled">
          {{ opt.label }}
        </option>
      </select>
      <ChevronDown
        aria-hidden="true"
        class="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-ink-muted"
      />
    </div>
    <p
      v-if="error"
      :id="msgId"
      role="alert"
      class="animate-reme-message mt-1.5 text-label font-medium text-status-danger"
    >
      {{ error }}
    </p>
    <p v-else-if="hint" :id="msgId" class="mt-1.5 text-caption text-ink-muted">{{ typo(hint) }}</p>
  </div>
</template>
