<script setup lang="ts">
import type { PresetId } from '~~/shared/constants/presets'
import type { Mechanic } from '~~/shared/domain/mechanic'
import UiInput from '~/components/ui/UiInput.vue'
import MechanicPicker from './MechanicPicker.vue'
import PresetPicker from './PresetPicker.vue'

const name = defineModel<string>('name', { required: true })
const mechanic = defineModel<Mechanic>('mechanic', { required: true })
const preset = defineModel<PresetId>('preset', { required: true })
</script>

<template>
  <UiInput
    v-model="name"
    label="Название акции"
    optional-label="необязательно"
    :maxlength="120"
    placeholder="Попадёт в адрес акции"
  />
  <MechanicPicker v-model="mechanic" />
  <div>
    <span class="mb-2 block text-label font-medium text-ink-secondary">Оформление</span>
    <PresetPicker v-model="preset" :mechanic="mechanic" />
  </div>
</template>
