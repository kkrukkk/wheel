<script setup lang="ts">
import { CalendarRange, ChevronDown } from '@lucide/vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import { hasLeadPeriod, leadDates, periodDates } from '~/utils/leadPeriod'
import { DAY_MS, formatMskDateYmd } from '~~/shared/domain/msk'
import { leadPeriodSchema, type LeadPeriod } from '~~/shared/schemas/admin'

const period = defineModel<LeadPeriod>({ required: true })
const open = ref(false)
const formId = useId()
const dateBy = ref('issued')
const from = ref('')
const to = ref('')
const options = Object.entries(leadDates).map(([value, { label }]) => ({ value, label }))
const active = computed(() => hasLeadPeriod(period.value))
const label = computed(
  () => leadDates[period.value.dateBy].label + ' · ' + periodDates(period.value)
)
const today = ref(0)
const shortcuts = computed(() =>
  [1, 7, 30].map((days) => {
    const span = (days - 1) * DAY_MS
    const upcoming = dateBy.value === 'expires'
    return {
      days,
      from: formatMskDateYmd(upcoming ? today.value : today.value - span),
      to: formatMskDateYmd(upcoming ? today.value + span : today.value),
    }
  })
)
const selection = computed(() =>
  leadPeriodSchema.safeParse({
    dateBy: dateBy.value,
    from: from.value || undefined,
    to: to.value || undefined,
  })
)

function edit() {
  today.value = Date.now()
  dateBy.value = period.value.dateBy
  from.value = period.value.from ?? ''
  to.value = period.value.to ?? ''
  open.value = true
}

function setDays(range: { from: string; to: string }) {
  from.value = range.from
  to.value = range.to
}

function apply() {
  if (!selection.value.success) return
  period.value = selection.value.data
  open.value = false
}

function reset() {
  period.value = { dateBy: 'issued' }
  open.value = false
}
</script>

<template>
  <UiButton
    :variant="active ? 'secondary' : 'ghost'"
    :class="{ '@max-work:w-full': active }"
    aria-haspopup="dialog"
    :aria-label="active ? 'Период заявок. ' + label : 'Период заявок'"
    @click="edit"
  >
    <CalendarRange aria-hidden="true" class="size-4 shrink-0" />
    <span class="text-label tabular-nums text-balance">
      {{ active ? label : 'Период' }}
    </span>
    <ChevronDown aria-hidden="true" class="size-3.5 shrink-0" />
  </UiButton>
  <UiDialog v-model:open="open" title="Период заявок" mobile-sheet>
    <form :id="formId" class="space-y-4" @submit.prevent="apply">
      <UiSelect v-model="dateBy" label="Событие" :options="options" />
      <div>
        <p class="mb-1.5 text-label text-ink-secondary">
          {{
            dateBy === 'expires'
              ? 'Ближайшие дни, включая сегодня'
              : 'Последние дни, включая сегодня'
          }}
        </p>
        <div class="ui-segmented grid grid-cols-3">
          <button
            v-for="range in shortcuts"
            :key="range.days"
            :aria-pressed="from === range.from && to === range.to"
            type="button"
            @click="setDays(range)"
          >
            {{ range.days === 1 ? 'Сегодня' : range.days + ' дней' }}
          </button>
        </div>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <UiInput v-model="from" type="date" label="С даты (МСК)" />
        <UiInput v-model="to" type="date" label="По дату (МСК)" />
      </div>
      <p v-if="!selection.success" role="alert" class="text-label text-status-danger">
        {{
          from && to && from > to
            ? 'Начало периода должно быть не позже окончания.'
            : 'Проверьте даты периода.'
        }}
      </p>
      <p v-else class="text-label text-pretty text-ink-secondary">
        <template v-if="dateBy === 'redeemed'"
          >В списке будут только погашенные сертификаты.
        </template>
        <template v-else-if="dateBy === 'expires'">Ближайшие сроки идут первыми. </template>
        Выбранные даты действуют и для выгрузки.
      </p>
    </form>
    <template #footer>
      <UiButton v-if="active" variant="ghost" class="mr-auto" @click="reset">Сбросить</UiButton>
      <UiButton v-else variant="secondary" @click="open = false">Отмена</UiButton>
      <UiButton :form="formId" type="submit" :disabled="!selection.success">Применить</UiButton>
    </template>
  </UiDialog>
</template>
