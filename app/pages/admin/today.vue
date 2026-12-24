<script setup lang="ts">
import {
  AlertTriangle,
  CalendarCheck,
  ChevronDown,
  Clock,
  Phone,
  PhoneMissed,
  X,
} from '@lucide/vue'
import AdminShell from '~/components/admin/AdminShell.vue'
import CampaignCover from '~/components/admin/CampaignCover.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiEmptyState from '~/components/ui/UiEmptyState.vue'
import UiMenu, { type MenuItem } from '~/components/ui/UiMenu.vue'
import UiSkeleton from '~/components/ui/UiSkeleton.vue'
import { extractApiErrorMessage } from '~/composables/useStaffAuth'
import { useToast } from '~/composables/useToast'
import { formatRuNumber } from '~~/shared/constants/presets'
import { campaignWarnings } from '~~/shared/domain/campaign-row'
import {
  DAY_MS,
  formatDaysRu,
  formatMskDateLongRu,
  formatMskDateTimeRu,
  formatMskDateYmd,
  mskDateStartMs,
} from '~~/shared/domain/msk'
import { formatPhoneDisplay } from '~~/shared/domain/phone'
import type { TodayCall, TodayReport } from '~~/shared/domain/today'
import { sectorSwatch } from '~~/shared/domain/wheel'

definePageMeta({ layout: false, middleware: ['staff-auth'] })
useSeoMeta({ title: 'Сегодня — Re’Me Clinic' })

const CAMPAIGN_LIMIT = 6
const toast = useToast()
const {
  data: report,
  error,
  pending,
  refresh,
} = await useFetch<TodayReport>('/api/admin/today', useStaffFetchOptions())

const ymd = computed(() => formatMskDateYmd(report.value?.nowMs ?? Date.now()))
const dayStart = computed(() => mskDateStartMs(ymd.value))
const weekday = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', timeZone: 'Europe/Moscow' })
const dateLabel = computed(
  () =>
    formatMskDateLongRu(dayStart.value).replace(/ \d{4}$/, '') +
    ', ' +
    weekday.format(dayStart.value)
)

const numbers = computed(() => {
  const now = report.value
  if (!now) return []
  const day = { from: ymd.value, to: ymd.value }
  return [
    {
      label: 'Входы',
      ...now.entries,
      to: { path: '/admin/analytics', query: { period: 'today' } },
    },
    { label: 'Сертификаты', ...now.issued, to: { path: '/admin/leads', query: day } },
    {
      label: 'Погашения',
      ...now.redeemed,
      to: { path: '/admin/leads', query: { ...day, dateBy: 'redeemed' } },
    },
  ]
})

function calendarDay(ms: number) {
  const days = Math.floor((ms - dayStart.value) / DAY_MS)
  if (days === 0) return 'сегодня'
  if (days === 1) return 'завтра'
  if (days === -1) return 'вчера'
  return formatMskDateLongRu(ms).replace(/ \d{4}$/, '')
}
function reason(call: TodayCall) {
  const now = report.value!.nowMs
  switch (call.reason) {
    case 'missed':
      return 'не дозвонились'
    case 'expiring':
      return 'истекает ' + calendarDay(call.expiresAtMs)
    case 'waiting':
      return 'ждёт ' + formatDaysRu(Math.floor((now - call.issuedAtMs) / DAY_MS))
    case 'fresh': {
      const minutes = Math.floor((now - call.issuedAtMs) / 60_000)
      if (minutes < 1) return 'только что'
      if (minutes < 60) return minutes + '\u00a0мин назад'
      return (
        calendarDay(call.issuedAtMs) + ', ' + formatMskDateTimeRu(call.issuedAtMs).slice(12, 17)
      )
    }
  }
}
const guestOf = (call: TodayCall) => call.name || formatPhoneDisplay(call.phone)

const outcomes = {
  booked: { label: 'Записан на приём', icon: CalendarCheck, body: { followUpStatus: 'BOOKED' } },
  missed: {
    label: 'Не дозвонились',
    icon: PhoneMissed,
    body: { followUpNote: 'Не дозвонились' },
  },
  later: {
    label: 'Перезвонить позднее',
    icon: Clock,
    body: { followUpStatus: 'CONTACTED', followUpNote: 'Перезвонить позднее' },
  },
  lost: { label: 'Отказ', icon: X, body: { followUpStatus: 'LOST' } },
} as const
const outcomeItems: MenuItem[] = Object.entries(outcomes).map(([id, { label, icon }]) => ({
  id,
  label,
  icon,
  separatorBefore: id === 'lost',
}))

const queue = useTemplateRef<HTMLElement>('queue')
const saving = ref<string | null>(null)
async function finishCall(call: TodayCall, id: string) {
  if (saving.value) return
  const outcome = outcomes[id as keyof typeof outcomes]
  const place = report.value?.calls.indexOf(call) ?? 0
  saving.value = call.opaqueId
  try {
    await $fetch(`/api/admin/leads/${call.opaqueId}/followup`, {
      method: 'PATCH',
      body: outcome.body,
    })
    toast.success(outcome.label, guestOf(call))
    await refresh()
    // The row has gone or moved: the keyboard goes on from the guest who took its place.
    await nextTick()
    const rows = queue.value?.querySelectorAll<HTMLElement>('[data-call]') ?? []
    ;(rows[Math.min(place, rows.length - 1)] ?? queue.value)?.focus({ preventScroll: true })
  } catch (err) {
    toast.error('Не удалось сохранить итог звонка', extractApiErrorMessage(err))
  } finally {
    saving.value = null
  }
}

// The page stays open at the desk for hours: show the current queue on every return to it.
function onReturn() {
  if (document.visibilityState === 'visible' && !saving.value) void refresh()
}
onMounted(() => document.addEventListener('visibilitychange', onReturn))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onReturn))
</script>

<template>
  <AdminShell active-section="today" page-title="Сегодня">
    <template #actions>
      <p class="text-data text-ink-secondary">{{ dateLabel }}</p>
    </template>

    <UiEmptyState
      v-if="error"
      tone="danger"
      title="Не удалось загрузить день"
      description="Проверьте соединение и попробуйте ещё раз."
    >
      <template #action>
        <UiButton variant="secondary" @click="refresh()">Повторить</UiButton>
      </template>
    </UiEmptyState>

    <div
      v-else
      class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)] lg:grid-rows-[auto_1fr] lg:gap-5"
    >
      <section class="ui-panel lg:col-start-2" aria-label="Итоги дня">
        <div v-if="report" class="-mx-2 grid grid-cols-3 tabular-nums">
          <NuxtLink
            v-for="item in numbers"
            :key="item.label"
            :to="item.to"
            class="min-w-0 rounded-control px-2 py-1 hover:bg-canvas"
          >
            <span class="block text-label text-ink-secondary">{{ item.label }}</span>
            <span class="mt-1 block text-title-lg font-semibold text-ink">{{
              formatRuNumber(item.today)
            }}</span>
            <span class="mt-0.5 block text-label text-ink-secondary"
              >вчера {{ formatRuNumber(item.yesterday) }}</span
            >
          </NuxtLink>
        </div>
        <div v-else class="grid grid-cols-3 gap-4" aria-hidden="true">
          <UiSkeleton v-for="n in 3" :key="n" height-class="h-18" />
        </div>
      </section>

      <section
        ref="queue"
        tabindex="-1"
        class="ui-list @container lg:col-start-1 lg:row-span-2 lg:row-start-1"
        aria-labelledby="calls-heading"
        :aria-busy="pending || undefined"
      >
        <div class="flex items-baseline justify-between gap-3 border-b border-border px-4 py-3">
          <h2 id="calls-heading" class="text-body font-semibold">Кому позвонить</h2>
          <NuxtLink
            v-if="report?.callsTotal"
            to="/admin/leads?followUpStatus=OPEN"
            class="-my-2 inline-flex min-h-target items-center text-label font-medium text-accent hover:underline dense:min-h-9"
          >
            Все, кто ждёт записи
          </NuxtLink>
        </div>
        <div v-if="!report" class="divide-y divide-border" aria-hidden="true">
          <div v-for="n in 5" :key="n" class="space-y-2 px-4 py-3">
            <UiSkeleton height-class="h-4" width-class="w-1/2" />
            <UiSkeleton height-class="h-3" width-class="w-1/3" />
          </div>
        </div>
        <p v-else-if="!report.calls.length" class="px-4 py-8 text-center text-ink-secondary">
          Звонить некому. Гости появятся здесь, как только получат подарок.
        </p>
        <ul v-else class="divide-y divide-border">
          <li
            v-for="call in report.calls"
            :key="call.opaqueId"
            class="flex items-center gap-0.5 pr-1.5 transition-opacity"
            :class="{ 'opacity-60': saving === call.opaqueId }"
          >
            <NuxtLink
              :to="'/admin/leads/' + call.opaqueId"
              data-call
              class="grid min-w-0 flex-1 gap-y-0.5 py-2.5 pr-1 pl-4 focus-visible:-outline-offset-2 hover:bg-canvas @[38rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_9rem] @[38rem]:items-center @[38rem]:gap-x-4"
            >
              <div class="min-w-0">
                <p class="truncate font-semibold tabular-nums">{{ guestOf(call) }}</p>
                <p
                  v-if="call.name"
                  class="mt-0.5 hidden text-label text-ink-secondary tabular-nums @[38rem]:block"
                >
                  {{ formatPhoneDisplay(call.phone) }}
                </p>
              </div>
              <div class="hidden min-w-0 @[38rem]:block">
                <p class="truncate">{{ call.gift }}</p>
                <p class="mt-0.5 truncate text-label text-ink-secondary">{{ call.campaign }}</p>
              </div>
              <p class="flex min-w-0 text-label whitespace-pre text-ink-secondary">
                <span class="truncate @[38rem]:hidden">{{ call.gift }}</span>
                <span class="@[38rem]:hidden" aria-hidden="true"> · </span>
                <span
                  class="shrink-0"
                  :class="{ 'font-medium text-status-warning': call.reason === 'expiring' }"
                  >{{ reason(call) }}</span
                >
              </p>
            </NuxtLink>
            <UiButton
              variant="ghost"
              icon-only
              :href="'tel:' + call.phone"
              :aria-label="'Позвонить: ' + guestOf(call)"
              title="Позвонить"
            >
              <Phone aria-hidden="true" class="size-4" />
            </UiButton>
            <UiMenu
              label="Итог звонка"
              :items="outcomeItems"
              @select="(id: string) => finishCall(call, id)"
            >
              <template #trigger>
                <UiButton
                  variant="ghost"
                  :aria-label="'Итог звонка: ' + guestOf(call)"
                  :disabled="!!saving"
                >
                  Итог<ChevronDown aria-hidden="true" class="size-4" />
                </UiButton>
              </template>
            </UiMenu>
          </li>
        </ul>
      </section>

      <section v-if="report" class="ui-list lg:col-start-2" aria-labelledby="running-heading">
        <div class="flex items-baseline justify-between gap-3 border-b border-border px-4 py-3">
          <h2 id="running-heading" class="text-body font-semibold">Акции</h2>
          <span v-if="report.campaigns.length" class="text-label text-ink-secondary"
            >Сертификаты сегодня</span
          >
        </div>
        <div v-if="!report.campaigns.length" class="px-4 py-6 text-center">
          <p class="text-ink-secondary">Ни одна акция сейчас не идёт.</p>
          <UiButton to="/admin/campaigns" class="mt-3">Перейти к акциям</UiButton>
        </div>
        <ul v-else class="divide-y divide-border">
          <li v-for="row in report.campaigns.slice(0, CAMPAIGN_LIMIT)" :key="row.id">
            <NuxtLink
              :to="`/admin/campaigns/${row.id}/edit`"
              class="flex items-center gap-3 px-4 py-2.5 focus-visible:-outline-offset-2 hover:bg-canvas"
            >
              <CampaignCover
                :mechanic="row.live.mechanic"
                :preset-id="row.live.presetId"
                :rim="row.live.rimStyle"
                :background="row.live.background"
                :colors="row.live.sectors.map(sectorSwatch)"
                class="h-10 w-14 rounded-control"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate font-medium" :title="row.live.name">{{
                  row.live.name
                }}</span>
                <span
                  v-if="campaignWarnings(row)[0]"
                  class="mt-0.5 flex items-center gap-1 text-label font-medium text-status-warning"
                >
                  <AlertTriangle aria-hidden="true" class="size-3.5 shrink-0" />
                  <span class="truncate">{{ campaignWarnings(row)[0] }}</span>
                </span>
                <span v-else class="mt-0.5 block truncate text-label text-ink-secondary">{{
                  row.status === 'PAUSED'
                    ? 'На паузе'
                    : row.issuanceWindow === 'prestart'
                      ? 'Начнётся ' + row.startsAtLabel
                      : row.endsInDays === null
                        ? 'Без даты окончания'
                        : 'До ' + row.endsAtLabel
                }}</span>
              </span>
              <span class="shrink-0 text-body font-semibold tabular-nums">{{
                formatRuNumber(row.issuedToday)
              }}</span>
            </NuxtLink>
          </li>
        </ul>
        <NuxtLink
          v-if="report.campaigns.length > CAMPAIGN_LIMIT"
          to="/admin/campaigns"
          class="flex min-h-target items-center border-t border-border px-4 text-label font-medium text-accent hover:underline dense:min-h-9"
        >
          Все акции
        </NuxtLink>
      </section>
    </div>
  </AdminShell>
</template>
