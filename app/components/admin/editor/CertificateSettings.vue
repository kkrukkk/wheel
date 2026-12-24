<script setup lang="ts">
import UiSelect from '~/components/ui/UiSelect.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiTextarea from '~/components/ui/UiTextarea.vue'
import type { CampaignEditorPayload, SectorEditorInput } from '~~/shared/schemas/campaign'
import type { EntitlementStatus } from '~~/shared/constants/presets'
import { sectorKey } from '~/utils/editorControls'
import { typo, prizeRest } from '~~/shared/domain/typography'

const result = defineModel<CampaignEditorPayload['result']>({ required: true })
const props = defineProps<{
  /** An invitation gives one gift without a draw; an event also needs no booking. */
  invite?: boolean
  event?: boolean
  sectors: SectorEditorInput[]
  selected: string
  status: EntitlementStatus | undefined
  fieldError: (target: string) => string | null
  /** An ended campaign: the preview controls work, the texts cannot change. */
  readonly?: boolean
}>()
const emit = defineEmits<{
  select: [id: string]
  edit: [sector: SectorEditorInput]
  status: [status: EntitlementStatus]
}>()
const current = computed(() => props.sectors.find((s) => sectorKey(s) === props.selected))
const prizeOptions = computed(() =>
  props.sectors.map((s) => ({
    value: sectorKey(s),
    label: [s.shortLabel, s.shortSublabel || prizeRest(s.shortLabel, s.serviceLine || s.fullTitle)]
      .filter(Boolean)
      .map((text) => typo(text))
      .join(' · '),
  }))
)
const overrides = computed(() => {
  const s = current.value
  if (!s) return ''
  return [
    s.resultHeadlineOverride && 'заголовок',
    s.resultDescriptionOverride && 'подпись',
    s.sqnsUrlOverride && 'ссылка на запись',
    s.bookingLabel && 'кнопка записи',
  ]
    .filter(Boolean)
    .join(', ')
})
const resultStatusPreviewOptions: Array<{ id: EntitlementStatus; label: string }> = [
  { id: 'ISSUED', label: 'Действует' },
  { id: 'REDEEMED', label: 'Погашен' },
  { id: 'EXPIRED', label: 'Истёк' },
  { id: 'VOIDED', label: 'Аннулирован' },
]
</script>
<template>
  <section v-if="sectors.length" aria-labelledby="certificate-gifts" class="space-y-2">
    <div class="flex min-h-11 items-center justify-between gap-2 dense:min-h-9">
      <h3 id="certificate-gifts" class="text-body font-semibold">Сертификат</h3>
      <button
        v-if="current && !readonly"
        type="button"
        class="inline-flex min-h-11 items-center gap-1.5 rounded-control text-label font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus dense:min-h-9"
        @click="emit('edit', current)"
      >
        Изменить подарок
      </button>
    </div>
    <UiSelect
      v-if="sectors.length > 1"
      label="Подарок для предпросмотра"
      :model-value="selected"
      :options="prizeOptions"
      @update:model-value="emit('select', $event)"
    />
    <p v-if="overrides" class="text-label text-ink-secondary">
      Особые настройки подарка — {{ overrides }}.
    </p>
  </section>
  <div class="space-y-2">
    <span id="result-status-preview" class="block text-label font-medium text-ink-secondary">
      Состояние сертификата
    </span>
    <div
      class="ui-segmented grid grid-cols-2 @min-[22rem]:grid-cols-[1fr_1fr_0.85fr_1.25fr] [&>button]:px-1"
      role="group"
      aria-labelledby="result-status-preview"
    >
      <button
        v-for="st in resultStatusPreviewOptions"
        :key="st.id"
        type="button"
        :aria-pressed="status === st.id"
        @click="emit('status', st.id)"
      >
        {{ st.label }}
      </button>
    </div>
  </div>
  <fieldset
    :disabled="readonly"
    class="m-0 min-w-0 space-y-4 border-0 border-t border-border p-0 pt-4"
  >
    <h3 class="text-body font-semibold">Общее оформление</h3>
    <UiInput
      v-model="result.resultHeadline"
      data-field="result.resultHeadline"
      :error="fieldError('result.resultHeadline')"
      :maxlength="120"
      label="Надзаголовок сертификата"
    />
    <UiTextarea
      v-model="result.resultDescription"
      data-field="result.resultDescription"
      :error="fieldError('result.resultDescription')"
      :maxlength="500"
      label="Подпись под промокодом"
      optional-label="необязательно"
      :rows="1"
    />
    <UiInput
      v-if="!event"
      v-model="result.sqnsBookingUrl"
      data-field="result.sqnsBookingUrl"
      :error="fieldError('result.sqnsBookingUrl')"
      :maxlength="500"
      type="url"
      inputmode="url"
      autocomplete="off"
      :spellcheck="false"
      label="Ссылка на онлайн-запись SQNS"
      mono
      hint="Метка акции добавится автоматически при переходе гостя на запись."
    />
    <p class="text-label text-ink-secondary">
      {{ invite ? 'Проверка выдачи' : 'Тестовый розыгрыш' }} не создаёт заявку и не расходует
      подарки.
    </p>
  </fieldset>
</template>
