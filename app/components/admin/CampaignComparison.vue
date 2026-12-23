<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import type { AnalyticsResponse } from '~~/shared/domain/analytics'
import type { LeadPeriod } from '~~/shared/schemas/admin'
import { share } from '~/utils/analyticsReport'
import { periodDates } from '~/utils/leadPeriod'
import UiSelect from '~/components/ui/UiSelect.vue'
import LeadCountLink from './LeadCountLink.vue'
import ListPagination from './ListPagination.vue'

const props = defineProps<{
  results: AnalyticsResponse['campaignResults']
  campaigns: { value: string; label: string }[]
  period: LeadPeriod
}>()
const emit = defineEmits<{ select: [campaignId: string] }>()

const sortOptions = [
  { value: 'visits', label: 'Больше визитов' },
  { value: 'rate', label: 'Выше доля визитов' },
  { value: 'issued', label: 'Больше выдач' },
  { value: 'redeemed', label: 'Больше погашений' },
]
const metrics = [
  { key: 'issued', label: 'Выдано' },
  { key: 'visits', label: 'Визиты' },
  { key: 'redeemed', label: 'Погашено' },
] as const
const sort = useState('analytics:campaign-sort', () => 'visits')
const pageSize = 5
const pages = computed(() => Math.ceil(props.results.length / pageSize))
// Keep the page on return from a lead, but start at the top after changing the date range.
const saved = useState('analytics:campaign-page', () => ({ range: '', page: 1 }))
const range = computed(() => periodDates(props.period))
const page = computed({
  get: () => (saved.value.range === range.value ? Math.min(saved.value.page, pages.value) : 1),
  set: (page: number) => {
    saved.value = { range: range.value, page }
  },
})
watch(sort, () => {
  page.value = 1
})

const rows = computed(() => {
  const names = new Map(props.campaigns.map(({ value, label }) => [value, label]))
  const key =
    sort.value === 'rate' || sort.value === 'issued' || sort.value === 'redeemed'
      ? sort.value
      : 'visits'
  return props.results
    .map((item) => ({
      ...item,
      name: names.get(item.campaignId) ?? 'Акция',
      rate: item.visits / item.issued,
    }))
    .sort((a, b) => {
      return (
        b[key] - a[key] ||
        b.visits - a.visits ||
        b.issued - a.issued ||
        a.name.localeCompare(b.name, 'ru')
      )
    })
})
const visible = computed(() => rows.value.slice((page.value - 1) * pageSize, page.value * pageSize))
</script>

<template>
  <section aria-labelledby="campaign-comparison" class="mt-4 ui-panel">
    <div class="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
      <div>
        <h2 id="campaign-comparison" class="text-body font-semibold">Сравнение акций</h2>
        <p class="mt-1 text-label text-ink-secondary">По дате выдачи · {{ range }}</p>
      </div>
      <UiSelect
        v-model="sort"
        :options="sortOptions"
        aria-label="Сортировка акций"
        class="sm:max-w-56"
      />
    </div>
    <div
      aria-hidden="true"
      class="mt-4 hidden items-center gap-3 pb-2 text-right text-label text-ink-secondary @work:grid @work:grid-cols-[minmax(0,1fr)_repeat(3,7rem)_minmax(11rem,22%)]"
    >
      <span class="text-left">Акция</span>
      <span v-for="metric in metrics" :key="metric.key" class="pr-7">{{ metric.label }}</span>
      <span>Доля визитов</span>
    </div>
    <ul
      class="mt-3 divide-y divide-border border-t border-border tabular-nums @work:mt-0"
      :class="{ 'border-b': pages === 1 }"
    >
      <li
        v-for="row in visible"
        :key="row.campaignId"
        class="grid grid-cols-3 items-center gap-x-1 pb-4 @work:grid-cols-[minmax(0,1fr)_repeat(3,7rem)_minmax(11rem,22%)] @work:gap-x-3 @work:py-1.5"
      >
        <button
          type="button"
          class="group col-span-3 flex min-h-target items-center justify-between gap-1.5 rounded-control py-1.5 text-left text-data font-medium wrap-anywhere hover:text-accent dense:min-h-9 @work:col-span-1 @work:justify-start"
          @click="emit('select', row.campaignId)"
        >
          <span>{{ row.name }}<span class="sr-only">. Аналитика акции</span></span>
          <ChevronRight
            aria-hidden="true"
            class="size-4 shrink-0 text-ink-secondary group-hover:text-accent"
          />
        </button>
        <LeadCountLink
          v-for="metric in metrics"
          :key="metric.key"
          :campaign-id="row.campaignId"
          :period="period"
          :label="metric.label"
          :count="row[metric.key]"
          :status="metric.key === 'redeemed' ? 'REDEEMED' : undefined"
          :visited="metric.key === 'visits'"
          :campaign-name="row.name"
        />
        <div class="col-span-3 mt-3 flex items-center gap-3 text-label @work:col-span-1 @work:mt-0">
          <span class="text-ink-secondary @work:sr-only">Доля визитов</span>
          <span
            aria-hidden="true"
            class="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-subtle"
          >
            <span
              class="block h-full rounded-full bg-status-success"
              :style="{ width: row.rate * 100 + '%' }"
            />
          </span>
          <span class="min-w-14 text-right font-semibold">{{ share(row.visits, row.issued) }}</span>
        </div>
      </li>
    </ul>
    <ListPagination v-model="page" :total="rows.length" :total-pages="pages" class="mt-0" />
    <p class="mt-3 text-label text-pretty text-ink-secondary">
      Визит подтверждает этап «Визит состоялся» или погашение сертификата. Каждую заявку учитываем
      один раз, даже если гость пришёл позже выбранного периода.
    </p>
  </section>
</template>
