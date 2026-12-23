<script setup lang="ts">
import { ChevronDown } from '@lucide/vue'
import { modeName } from '~/utils/analyticsReport'
import type { JourneyCohort } from '~~/shared/domain/analytics'
import { formatRuNumber } from '~~/shared/constants/presets'

/** Every counted step of a visit, one column per scenario. */
const props = defineProps<{ cohorts: JourneyCohort[] }>()
const happened = (key: 'unclaimed' | 'respins' | 'downloaded') =>
  props.cohorts.some((c) => c[key] > 0)
const steps = computed(
  () =>
    ({
      focused: 'Перешли к форме',
      inputs: 'Начали ввод',
      errors: 'Ошибка формы',
      spins: 'Участвовали',
      respins: 'Вторая попытка',
      rejected: 'Получили отказ',
      landed: 'Увидели подарок',
      ...(happened('unclaimed') ? { unclaimed: 'Выиграли, но не забрали' } : {}),
      shown: 'Увидели сертификат',
      copied: 'Скопировали код',
      // Earlier versions offered a PNG. Only historical reports can have this step.
      ...(happened('downloaded') ? { downloaded: 'Скачивали сертификат' } : {}),
      clicks: 'Перешли к записи или позвонили',
      contacted: 'Удалось связаться',
      withdrawn: 'Отозвали согласие',
      bookings: 'Записались',
      visits: 'Пришли',
      ...(props.cohorts.some((c) => c.mature) ? { visits30: 'Пришли за 30 дней' } : {}),
      redeemed: 'Погасили',
      unresolved: 'Исход неизвестен',
    }) satisfies Partial<Record<keyof JourneyCohort, string>>
)
</script>
<template>
  <details class="group">
    <summary class="ui-disclosure">
      Все шаги и ошибки<ChevronDown
        aria-hidden="true"
        class="size-4 transition-transform duration-[var(--duration-fast)] group-open:rotate-180"
      />
    </summary>
    <p class="my-3 text-label text-pretty text-ink-secondary">
      Входы в одной вкладке за 30 минут считаем один раз. Визиты учитываем и без онлайн-записи.
      <template v-if="happened('respins')">Вторую попытку считаем от тех, кто участвовал.</template>
      {{
        cohorts.some((c) => c.mature)
          ? 'Визиты за 30 дней считаем, когда с момента входа прошло 30 дней.'
          : 'Для оценки визитов за 30 дней ещё рано.'
      }}
    </p>
    <table
      aria-label="Все шаги и ошибки по сценариям"
      class="w-full table-fixed text-right text-label tabular-nums"
    >
      <thead>
        <tr>
          <th class="w-[44%] @max-[18rem]:w-[36%] text-left font-medium" scope="col">Действие</th>
          <th
            v-for="c in cohorts"
            :key="c.mode"
            scope="col"
            class="pb-1 text-pretty font-medium @max-[18rem]:text-caption"
          >
            {{ modeName(c.mode) }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(label, key) in steps" :key="key" class="border-t border-border">
          <th
            scope="row"
            class="py-1.5 text-left font-normal text-ink-secondary @max-[18rem]:text-caption wrap-anywhere"
          >
            {{ label }}
          </th>
          <td v-for="c in cohorts" :key="c.mode">
            {{ key === 'visits30' && !c.mature ? '—' : formatRuNumber(c[key]) }}
          </td>
        </tr>
      </tbody>
    </table>
  </details>
</template>
