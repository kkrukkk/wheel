<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import type { AnalyticsResponse } from '~~/shared/domain/analytics'
import { formatRuNumber } from '~~/shared/constants/presets'
import { formatMskDateYmdToRu } from '~~/shared/domain/msk'
import { operationDates, reportDates, reportPeriod } from '~/utils/analyticsReport'
import { periodDates } from '~/utils/leadPeriod'
import UiButton from '~/components/ui/UiButton.vue'
import LeadCountLink from './LeadCountLink.vue'

const props = defineProps<{
  campaignId: string
  report: Pick<AnalyticsResponse, 'window' | 'timeline' | 'kpis' | 'outcomes'>
}>()
const selectedDate = defineModel<string>()
const dates = computed(() => reportDates(props.report.window))
const weekly = computed(() => props.report.timeline.unit === 'week')
const bars = computed(() =>
  props.report.timeline.buckets.map((item) => {
    const range = operationDates(props.report.window, props.report.timeline.unit, item.fromYmd)
    return { ...item, range, label: periodDates(range) }
  })
)
const latest = computed(() => bars.value.findLastIndex((item) => item.issued || item.redeemed))
const index = computed({
  get() {
    const chosen = bars.value.findIndex((item) => item.fromYmd === selectedDate.value)
    return chosen >= 0 ? chosen : Math.max(0, latest.value)
  },
  set(value: number) {
    selectedDate.value = bars.value[value]?.fromYmd
  },
})
const selected = computed(() => bars.value[index.value])
const peak = computed(() =>
  Math.max(1, ...bars.value.map((item) => Math.max(item.issued, item.redeemed)))
)
const ceiling = computed(() => {
  const scale = 10 ** Math.max(0, Math.floor(Math.log10(peak.value)) - 1)
  return Math.ceil(peak.value / (2 * scale)) * 2 * scale
})
function barHeight(count: number) {
  return count ? `max(2px, ${(count / ceiling.value) * 100}%)` : '0'
}

// Match the tick positions to actual columns, keeping both boundaries on narrow screens.
const ticks = computed(() => {
  const last = bars.value.length - 1
  const intervals = Math.min(6, last)
  const ticks = []
  for (let i = 0; i <= intervals && intervals > 0; i++) {
    const column = Math.round((last * i) / intervals)
    const range = bars.value[column]!.range
    const date = i === intervals ? range.to : range.from
    ticks.push({
      column,
      label: formatMskDateYmdToRu(date).slice(0, 5),
      compact: !i || i === intervals || i === Math.round(intervals / 2),
    })
  }
  return ticks
})
</script>

<template>
  <section class="mt-5 ui-panel tabular-nums" aria-labelledby="timeline-heading">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h2 id="timeline-heading" class="text-body font-semibold">Выдачи и погашения</h2>
      <p class="text-label text-ink-secondary">{{ reportPeriod(report.window) }} · МСК</p>
    </div>
    <p
      v-if="report.kpis.issued !== report.kpis.cohortIssued"
      class="mt-1 text-label text-pretty text-ink-secondary"
    >
      Здесь учитываются и выдачи гостям, которые зашли раньше. В воронке по дате входа —
      {{ formatRuNumber(report.kpis.cohortIssued) }}.
    </p>
    <div
      class="mt-4 grid gap-4"
      :class="bars.length > 1 && latest >= 0 ? 'lg:grid-cols-[16rem_1fr] lg:gap-7' : ''"
    >
      <div class="min-w-0">
        <div class="divide-y divide-border [&>*]:rounded-none">
          <LeadCountLink
            :campaign-id="campaignId"
            :period="{ ...dates, dateBy: 'issued' }"
            label="Выдано за период"
            :count="report.kpis.issued"
          />
          <LeadCountLink
            :campaign-id="campaignId"
            :period="{ ...dates, dateBy: 'issued' }"
            status="REDEEMED"
            label="Из них погашено"
            :count="report.kpis.redeemed"
          />
          <LeadCountLink
            :campaign-id="campaignId"
            :period="{ ...dates, dateBy: 'redeemed' }"
            label="Погашено за период"
            :count="report.timeline.redeemedTotal"
          />
        </div>
        <p class="mt-2 text-label text-pretty text-ink-secondary">
          Погашения за период включают сертификаты, выданные раньше.
          <template v-if="report.outcomes.voided">
            Аннулировано из выданных — {{ formatRuNumber(report.outcomes.voided) }}.
          </template>
        </p>
      </div>
      <div
        v-if="bars.length > 1 && latest >= 0 && selected"
        class="@container min-w-0 border-border max-lg:border-t max-lg:pt-3 lg:border-l lg:pl-7"
      >
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 class="text-data font-medium">
            {{ weekly ? 'Операции по неделям' : 'Операции по дням' }}
          </h3>
          <div class="flex items-center justify-between gap-1 @max-[27rem]:w-full">
            <UiButton
              variant="ghost"
              icon-only
              :aria-label="weekly ? 'Предыдущая неделя' : 'Предыдущий день'"
              :disabled="index === 0"
              @click="index--"
            >
              <ChevronLeft aria-hidden="true" class="size-4" />
            </UiButton>
            <span class="text-label font-medium" aria-live="polite" aria-atomic="true">
              {{ selected.label }}
              <span class="sr-only"
                >. Выдано {{ selected.issued }}, погашено {{ selected.redeemed }}</span
              >
            </span>
            <UiButton
              variant="ghost"
              icon-only
              :aria-label="weekly ? 'Следующая неделя' : 'Следующий день'"
              :disabled="index === bars.length - 1"
              @click="index++"
            >
              <ChevronRight aria-hidden="true" class="size-4" />
            </UiButton>
          </div>
        </div>
        <div
          class="mt-4 grid grid-cols-[auto_1fr] gap-x-2 text-caption text-ink-secondary"
          :style="{ '--columns': bars.length }"
        >
          <div
            class="flex flex-col items-end justify-between leading-none -my-1.5"
            aria-hidden="true"
          >
            <span>{{ formatRuNumber(ceiling) }}</span>
            <span>{{ formatRuNumber(ceiling / 2) }}</span>
            <span>0</span>
          </div>
          <div
            class="relative h-32 rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <div class="plot h-full items-end border-y border-border" aria-hidden="true">
              <div class="absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
              <div
                v-for="(bar, i) in bars"
                :key="bar.fromYmd"
                class="bar-pair relative flex h-full min-w-0 items-end justify-center rounded-t-sm"
                :class="{
                  'bg-surface-elevated after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-accent':
                    i === index,
                }"
              >
                <span class="bg-chart-issued" :style="{ height: barHeight(bar.issued) }" />
                <span class="bg-status-success" :style="{ height: barHeight(bar.redeemed) }" />
              </div>
            </div>
            <input
              v-model.number="index"
              class="plot-slider absolute inset-0 h-full w-full cursor-pointer touch-pan-y appearance-none opacity-0"
              type="range"
              min="0"
              :max="bars.length - 1"
              :aria-label="weekly ? 'Неделя операций' : 'День операций'"
              :aria-valuetext="`${selected.label}, выдано ${selected.issued}, погашено ${selected.redeemed}`"
            />
          </div>
          <div class="relative col-start-2 mt-2 h-4" aria-hidden="true">
            <span
              v-for="tick in ticks"
              :key="tick.column"
              class="plot-label absolute text-center"
              :class="{ '@max-[27rem]:hidden': !tick.compact }"
              :style="{ '--column': tick.column }"
              >{{ tick.label }}</span
            >
          </div>
        </div>
        <div
          class="mt-2 flex flex-wrap items-center gap-x-8 @max-[27rem]:justify-between @max-[27rem]:gap-x-2"
        >
          <LeadCountLink
            :campaign-id="campaignId"
            :period="{ ...selected.range, dateBy: 'issued' }"
            label="Выдано"
            :count="selected.issued"
          >
            <span aria-hidden="true" class="size-2.5 shrink-0 rounded-sm bg-chart-issued" />
          </LeadCountLink>
          <LeadCountLink
            :campaign-id="campaignId"
            :period="{ ...selected.range, dateBy: 'redeemed' }"
            label="Погашено"
            :count="selected.redeemed"
          >
            <span aria-hidden="true" class="size-2.5 shrink-0 rounded-sm bg-status-success" />
          </LeadCountLink>
          <span class="ml-auto text-label text-ink-secondary @max-[35rem]:hidden">
            {{ weekly ? 'Выберите неделю на графике' : 'Выберите день на графике' }}
          </span>
        </div>
        <div class="sr-only">
          <table>
            <caption>
              {{
                weekly ? 'Выдачи и погашения по неделям' : 'Выдачи и погашения по дням'
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col">Период</th>
                <th scope="col">Выдано</th>
                <th scope="col">Погашено</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="bar in bars" :key="bar.fromYmd">
                <th scope="row">{{ bar.label }}</th>
                <td>{{ bar.issued }}</td>
                <td>{{ bar.redeemed }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
    <p v-if="report.timeline.truncated" class="mt-2 text-label text-ink-secondary">
      На графике — последние 52 недели. Итоги рассчитаны за весь период.
    </p>
  </section>
</template>

<style scoped>
.plot {
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
}
.plot-label {
  width: 2.25rem;
  left: clamp(0px, (var(--column) + 0.5) * 100% / var(--columns) - 1.125rem, 100% - 2.25rem);
}
.bar-pair {
  gap: min(5%, 2px);
  padding-inline: min(10%, 0.5rem);
}
.bar-pair > span {
  flex: 1;
  max-width: 1.25rem;
  border-radius: 0.2rem 0.2rem 0 0;
}
/* Native keyboard and touch navigation with one slider step per pair of bars. */
.plot-slider::-webkit-slider-thumb {
  appearance: none;
  width: calc(100% / var(--columns));
  height: 100%;
}
.plot-slider::-moz-range-thumb {
  width: calc(100% / var(--columns));
  height: 100%;
}
</style>
