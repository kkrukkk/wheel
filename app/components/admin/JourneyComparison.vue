<script setup lang="ts">
import JourneySteps from './JourneySteps.vue'
import {
  billsTotal,
  certificateSteps,
  headlineSteps,
  participationSteps,
  modeName,
  modeMeasures,
  share,
} from '~/utils/analyticsReport'
import type { AnalyticsResponse, JourneyCohort } from '~~/shared/domain/analytics'
import { formatRuNumber } from '~~/shared/constants/presets'
const props = defineProps<{ stats: AnalyticsResponse['kpis']; cohorts: JourneyCohort[] }>()
/** With one scenario every number is already in the funnel; the second card only compares two. */
const compares = computed(() => props.cohorts.length > 1)
/** Second attempts are off in most campaigns; a row of zeros would only be noise. */
const hasRespins = computed(() => props.cohorts.some((c) => c.respins > 0))
const measures = computed(() =>
  modeMeasures.filter((m) => m.count !== 'respins' || hasRespins.value)
)

const bills = computed(() => billsTotal(props.stats))

/** The headline already shows entries, certificates and redemptions. */
const inHeadline = ['Входы на страницу', 'Получили сертификат', 'Погасили сертификат']
const groups = computed(() =>
  [
    {
      title: 'На странице акции',
      base: props.stats.views,
      steps: participationSteps(props.stats),
    },
    {
      title: 'Из выданных сертификатов',
      base: props.stats.cohortIssued,
      steps: certificateSteps(props.stats),
    },
  ]
    .filter((group) => group.base)
    .map((group) => ({
      ...group,
      steps: group.steps.filter((step) => !inHeadline.includes(step.label)),
    }))
)
</script>
<template>
  <div class="mt-4 grid items-start gap-4 lg:gap-5" :class="{ 'lg:grid-cols-2': compares }">
    <section class="ui-panel @container flex flex-col tabular-nums">
      <h2 class="text-body font-semibold text-ink">Воронка участия</h2>
      <dl class="mt-4 grid gap-x-4 gap-y-3 @min-[19rem]:grid-cols-3">
        <div
          v-for="step in headlineSteps(stats)"
          :key="step.label"
          class="grid min-w-0 grid-cols-[1fr_auto] items-center gap-x-2 @min-[19rem]:flex @min-[19rem]:flex-col @min-[19rem]:items-start"
        >
          <dt class="text-label text-ink-secondary">{{ step.label }}</dt>
          <dd
            class="row-span-2 text-title font-semibold text-ink @min-[19rem]:mt-1 @min-[19rem]:text-title-lg"
          >
            {{ formatRuNumber(step.count) }}
          </dd>
          <dd class="mt-0.5 text-label text-pretty text-ink-secondary">{{ step.note }}</dd>
        </div>
      </dl>
      <p v-if="bills" class="mt-4 text-label text-pretty text-ink-secondary">
        Оценка суммы чеков <span class="text-body font-semibold text-ink">{{ bills.sum }}</span> ·
        {{ bills.note }}
      </p>
      <div class="mt-5 grid gap-x-12 gap-y-5 border-t border-border pt-4 @min-[44rem]:grid-cols-2">
        <div v-for="group in groups" :key="group.title">
          <h3 class="text-data font-semibold">{{ group.title }}</h3>
          <dl class="mt-3 space-y-3.5">
            <div
              v-for="step in group.steps"
              :key="step.label"
              class="grid grid-cols-[1fr_auto_auto] items-baseline gap-x-3 gap-y-1.5 text-data"
            >
              <dt class="text-pretty text-ink">{{ step.label }}</dt>
              <dd class="font-semibold">{{ formatRuNumber(step.count) }}</dd>
              <dd class="min-w-14 text-right font-semibold">
                {{ share(step.count, group.base) }}
              </dd>
              <dd
                aria-hidden="true"
                class="col-span-full h-1.5 overflow-hidden rounded-full bg-surface-elevated"
              >
                <div
                  class="analytics-bar h-full rounded-full bg-status-success/85"
                  :style="{ width: (step.count / group.base) * 100 + '%' }"
                />
              </dd>
            </div>
          </dl>
        </div>
      </div>
      <JourneySteps v-if="cohorts.length && !compares" class="mt-4" :cohorts="cohorts" />
    </section>
    <section v-if="compares" class="ui-panel @container tabular-nums">
      <h2 class="text-body font-semibold">Сравнение сценариев</h2>
      <table
        class="mt-4 w-full table-fixed border-collapse text-right text-data tabular-nums"
        aria-label="Результаты сценариев"
      >
        <thead>
          <tr>
            <th
              scope="col"
              class="w-[38%] @max-[18rem]:w-[35%] text-left align-bottom pb-2 font-normal text-ink-secondary"
            >
              Первый шаг
            </th>
            <th
              v-for="c in cohorts"
              :key="c.mode"
              scope="col"
              class="pb-2 text-pretty align-bottom font-medium @max-[18rem]:text-caption"
            >
              {{ modeName(c.mode) }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-border border-y border-border">
          <tr>
            <th scope="row" class="py-2.5 text-left font-normal text-ink-secondary">Входы</th>
            <td v-for="c in cohorts" :key="c.mode" class="font-semibold">
              {{ formatRuNumber(c.entries) }}
            </td>
          </tr>
          <tr v-for="item in measures" :key="item.label">
            <th scope="row" class="py-3 text-left font-medium text-pretty">{{ item.label }}</th>
            <td v-for="c in cohorts" :key="c.mode" class="py-2.5">
              <template v-if="c[item.base]">
                <strong class="block text-data font-semibold">{{
                  share(c[item.count], c[item.base])
                }}</strong>
                <span class="text-caption text-ink-secondary"
                  >{{ formatRuNumber(c[item.count]) }} из {{ formatRuNumber(c[item.base]) }}</span
                >
              </template>
              <template v-else>
                <span aria-hidden="true" class="text-ink-muted">—</span>
                <span class="sr-only">Нет данных</span>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
      <JourneySteps class="mt-2" :cohorts="cohorts" />
    </section>
  </div>
</template>
<style scoped>
@keyframes analytics-bar-grow {
  from {
    transform: scaleX(0);
  }
}

.analytics-bar {
  transform-origin: left;
  animation: analytics-bar-grow var(--duration-reveal) var(--ease-out-standard) both;
}

@media (prefers-reduced-motion: reduce) {
  .analytics-bar {
    animation-name: reme-fade-in;
  }
}
</style>
