<script setup lang="ts">
import ListPagination from '~/components/admin/ListPagination.vue'
import { useToast } from '~/composables/useToast'
import { extractApiErrorMessage } from '~/composables/useStaffAuth'
import { formatMskDateYmd } from '~~/shared/domain/msk'
import {
  AlertTriangle,
  ChevronDown,
  Download,
  FileSpreadsheet,
  SearchX,
  SlidersHorizontal,
} from '@lucide/vue'
import AdminShell from '~/components/admin/AdminShell.vue'
import CertificateStatus from '~/components/admin/CertificateStatus.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiCheckbox from '~/components/ui/UiCheckbox.vue'
import UiEmptyState from '~/components/ui/UiEmptyState.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import UiSkeleton from '~/components/ui/UiSkeleton.vue'
import type { LeadListItemDTO } from '~~/shared/schemas/admin'
import { FOLLOW_UP_STATUSES } from '~~/shared/constants/domain'
import { FOLLOW_UP_STATUS_LABELS } from '~~/shared/domain/follow-up'
import { placementName } from '~~/shared/constants/placements'
import { formatTelegramDeliveryStatusRu } from '~~/shared/domain/audit-labels'
import { botLabels } from '~~/shared/domain/gift-delivery'
import { pluralRu } from '~~/shared/domain/typography'

interface LeadsResponse {
  items: LeadListItemDTO[]
  total: number
  page: number
  pageSize: number
  totalPages: number
  failedTelegramCount: number
  telegramInUse: boolean
}

definePageMeta({
  layout: false,
  scrollToTop: (_to, from) => from.name !== 'admin-leads-opaqueId',
  middleware: ['staff-auth'],
})

useSeoMeta({
  title: 'Заявки и сертификаты — Re’Me Clinic',
})

const route = useRoute()

const returnQueue = useLeadQueueReturn()
const saved =
  !Object.keys(route.query).length || route.fullPath === returnQueue.value?.sourcePath
    ? returnQueue.value
    : null
returnQueue.value = null
const mobileFiltersOpen = ref(saved?.filtersOpen ?? false)
const search = ref(
  saved?.search ?? (typeof route.query.search === 'string' ? route.query.search : '')
)
const debouncedSearch = ref(search.value)
const campaignId = ref(
  saved?.campaignId ?? (typeof route.query.campaignId === 'string' ? route.query.campaignId : 'ALL')
)
const statusFilter = ref(
  saved?.status ?? (typeof route.query.status === 'string' ? route.query.status : 'ALL')
)
const followUpFilter = ref(
  saved?.followUp ??
    (typeof route.query.followUpStatus === 'string' ? route.query.followUpStatus : 'ALL')
)
const onlyTgFailed = ref(
  saved?.onlyTgFailed ?? (route.query.tg === 'failed' || route.query.tgFailed === '1')
)
const page = ref(saved?.page ?? 1)
onBeforeRouteLeave((to) => {
  if (to.name !== 'admin-leads-opaqueId') return
  returnQueue.value = {
    sourcePath: route.fullPath,
    selectedId: String(to.params.opaqueId),
    search: search.value,
    campaignId: campaignId.value,
    status: statusFilter.value,
    followUp: followUpFilter.value,
    onlyTgFailed: onlyTgFailed.value,
    page: page.value,
    filtersOpen: mobileFiltersOpen.value,
    scrollY: window.scrollY,
  }
})
const pageSize = 20

watch(search, (val, _, onCleanup) => {
  const searchTimer = setTimeout(() => {
    debouncedSearch.value = val.trim()
    page.value = 1
  }, 260)
  onCleanup(() => clearTimeout(searchTimer))
})

watch(
  () => route.query,
  (q) => {
    const nextSearch = typeof q.search === 'string' ? q.search : ''
    if (nextSearch !== search.value) {
      search.value = nextSearch
      debouncedSearch.value = nextSearch.trim()
    }
    campaignId.value = typeof q.campaignId === 'string' ? q.campaignId : 'ALL'
    statusFilter.value = typeof q.status === 'string' ? q.status : 'ALL'
    followUpFilter.value = typeof q.followUpStatus === 'string' ? q.followUpStatus : 'ALL'
    onlyTgFailed.value = q.tg === 'failed' || q.tgFailed === '1'
  }
)

watch([campaignId, statusFilter, followUpFilter, onlyTgFailed], () => {
  page.value = 1
})

const campaignOptions = await useCampaignOptions()

const queryParams = computed(() => ({
  search: debouncedSearch.value || undefined,
  campaignId: campaignId.value !== 'ALL' ? campaignId.value : undefined,
  status: statusFilter.value !== 'ALL' ? statusFilter.value : undefined,
  followUpStatus: followUpFilter.value !== 'ALL' ? followUpFilter.value : undefined,
  tgFailed: onlyTgFailed.value ? '1' : undefined,
  page: page.value,
  pageSize,
}))

const {
  data: leadsRes,
  status: leadsStatus,
  error: leadsError,
  refresh: refreshLeads,
} = await useFetch<LeadsResponse>('/api/admin/leads', {
  ...useStaffFetchOptions(),
  method: 'POST',
  server: false,
  body: queryParams,
})

// The client-only search starts idle on the server. Keep its first render identical during hydration.
const loading = computed(() => leadsStatus.value === 'idle' || leadsStatus.value === 'pending')
const leads = computed(() => leadsRes.value?.items ?? [])
const channelLabels = { phone: 'Сайт', ...botLabels }
function guestLabel(lead: LeadListItemDTO) {
  if (lead.customerName) return lead.customerName
  if (lead.canonicalPhone || !lead.giftChannel) return lead.phoneFormatted
  return 'Гость из ' + channelLabels[lead.giftChannel]
}

// Rows load client-side. Restore only after pagination and filtering have settled.
const queue = ref<HTMLElement | null>(null)
const searchBox = ref<InstanceType<typeof UiInput> | null>(null)
onMounted(() => {
  if (!saved) return
  const restore = () => {
    const link = Array.from(queue.value?.querySelectorAll<HTMLElement>('[data-lead]') ?? []).find(
      (row) => row.dataset.lead === saved.selectedId
    )
    if (!link) {
      searchBox.value?.focus()
      return
    }
    link.focus({ preventScroll: true })
    window.scrollTo({ top: saved.scrollY, behavior: 'instant' })
    link.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }
  if (!loading.value) void nextTick(restore)
  else watch(loading, () => void nextTick(restore), { flush: 'post', once: true })
})
const total = computed(() => leadsRes.value?.total ?? 0)
const totalPages = computed(() => leadsRes.value?.totalPages ?? 1)
watch(
  leadsRes,
  (result) => {
    if (result && result.page === page.value && page.value > Math.max(1, result.totalPages)) {
      page.value = Math.max(1, result.totalPages)
    }
  },
  { immediate: true }
)
const failedTelegramCount = computed(() => leadsRes.value?.failedTelegramCount ?? 0)
const telegramInUse = computed(() => leadsRes.value?.telegramInUse ?? false)

const statusOptions = [
  { value: 'ALL', label: 'Все сертификаты' },
  { value: 'ISSUED', label: 'Действует' },
  { value: 'REDEEMED', label: 'Погашен' },
  { value: 'EXPIRED', label: 'Истёк' },
  { value: 'VOIDED', label: 'Аннулирован' },
]

const followUpOptions = [
  { value: 'ALL', label: 'Все этапы' },
  ...FOLLOW_UP_STATUSES.map((value) => ({ value, label: FOLLOW_UP_STATUS_LABELS[value] })),
]

const exporting = ref(false)
const toast = useToast()
async function exportFile(ext: 'csv' | 'xlsx') {
  if (exporting.value) return
  exporting.value = true
  try {
    const data = await $fetch<Blob>(`/api/admin/leads/export.${ext}`, {
      method: 'POST',
      body: { ...queryParams.value, search: search.value.trim() || undefined },
      responseType: 'blob',
    })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(data)
    a.download = `reme-leads-${formatMskDateYmd(Date.now())}.${ext}`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  } catch (err) {
    // With responseType 'blob' the error body arrives as a Blob too: read it back into JSON so
    // the server's message shows and an ended session goes to sign-in like everywhere else.
    const failure = err as { data?: unknown }
    if (failure.data instanceof Blob) {
      failure.data = await failure.data
        .text()
        .then((text) => JSON.parse(text) as unknown)
        .catch(() => undefined)
    }
    toast.error('Не удалось выгрузить заявки', extractApiErrorMessage(err, 'Повторите попытку.'))
  } finally {
    exporting.value = false
  }
}

const hasActiveFilters = computed(
  () =>
    Boolean(search.value) ||
    campaignId.value !== 'ALL' ||
    statusFilter.value !== 'ALL' ||
    followUpFilter.value !== 'ALL' ||
    onlyTgFailed.value
)

function resetFilters() {
  search.value = ''
  debouncedSearch.value = ''
  campaignId.value = 'ALL'
  statusFilter.value = 'ALL'
  followUpFilter.value = 'ALL'
  onlyTgFailed.value = false
  page.value = 1
}
</script>

<template>
  <AdminShell active-section="leads" page-title="Заявки и сертификаты">
    <!-- Filters Toolbar -->
    <section aria-label="Фильтры заявок" class="mb-2">
      <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-2 @work:grid-cols-12 @work:gap-3">
        <UiInput
          ref="searchBox"
          v-model="search"
          :maxlength="150"
          type="search"
          aria-label="Поиск по имени, телефону, коду или подарку"
          placeholder="Имя, телефон или код"
          class="@work:col-span-4"
        />

        <UiButton
          variant="secondary"
          class="max-sm:size-target max-sm:px-0 @work:hidden"
          :aria-expanded="mobileFiltersOpen"
          aria-controls="lead-filters"
          @click="mobileFiltersOpen = !mobileFiltersOpen"
        >
          <SlidersHorizontal aria-hidden="true" class="size-4" />
          <span class="max-sm:sr-only">Фильтры</span>
        </UiButton>
        <div
          id="lead-filters"
          class="col-span-2 min-w-0 gap-2 @work:gap-3 @work:col-span-8 @work:grid @work:grid-cols-3"
          :class="mobileFiltersOpen ? 'grid' : 'hidden'"
        >
          <div class="min-w-0">
            <UiSelect
              v-model="campaignId"
              :options="campaignOptions"
              aria-label="Фильтр по акции"
            />
          </div>

          <div class="min-w-0">
            <UiSelect
              v-model="statusFilter"
              :options="statusOptions"
              aria-label="Фильтр по статусу сертификата"
            />
          </div>

          <div class="min-w-0">
            <UiSelect
              v-model="followUpFilter"
              :options="followUpOptions"
              aria-label="Фильтр по этапу обработки"
            />
          </div>
        </div>
      </div>
      <div
        class="mt-1 flex min-h-target flex-wrap items-center justify-between gap-x-3 text-label text-ink-secondary dense:mt-2 dense:min-h-9"
      >
        <span role="status" class="tabular-nums">
          <template v-if="loading">Загружаем заявки…</template>
          <template v-else-if="!leadsError"
            >{{ total }} {{ pluralRu(total, 'заявка', 'заявки', 'заявок')
            }}<span class="@work:hidden"> · МСК</span></template
          >
        </span>
        <button
          v-if="hasActiveFilters && (leads.length || leadsError)"
          type="button"
          class="ms-auto min-h-11 font-medium text-accent dense:min-h-9 hover:underline"
          @click="resetFilters"
        >
          Сбросить фильтры
        </button>
        <UiCheckbox v-if="telegramInUse || onlyTgFailed" v-model="onlyTgFailed" compact>
          <span
            :class="failedTelegramCount ? 'text-status-danger' : 'text-ink-secondary'"
            class="text-data"
          >
            Сбои чата ({{ failedTelegramCount }})
          </span>
        </UiCheckbox>
      </div>
    </section>

    <!-- Loading Skeleton -->
    <div
      v-if="loading && !leadsRes"
      class="space-y-2.5 @work:space-y-0 @work:divide-y @work:divide-border @work:bg-surface @work:rounded-card @work:border @work:border-border"
      aria-hidden="true"
    >
      <div
        v-for="n in 5"
        :key="n"
        class="rounded-card border border-border bg-surface p-4 @work:grid @work:grid-cols-6 @work:items-center @work:gap-5 @work:rounded-none @work:border-0 @work:py-6"
      >
        <UiSkeleton height-class="h-4" width-class="w-2/3" />
        <UiSkeleton class="mt-2 @work:hidden" height-class="h-3" width-class="w-1/3" /><UiSkeleton
          v-for="i in 5"
          :key="i"
          class="hidden @work:block"
          height-class="h-4"
          width-class="w-5/6"
        />
      </div>
    </div>

    <UiEmptyState
      v-else-if="leadsError"
      tone="danger"
      title="Не удалось загрузить заявки"
      description="Проверьте соединение и попробуйте ещё раз."
    >
      <template #action>
        <UiButton variant="secondary" @click="refreshLeads()">Повторить</UiButton>
      </template>
    </UiEmptyState>

    <!-- Empty State -->
    <div v-else-if="leads.length === 0">
      <UiEmptyState
        :icon="hasActiveFilters ? SearchX : undefined"
        :title="hasActiveFilters ? 'Заявок по выбранным фильтрам нет' : 'Заявок пока нет'"
        :description="
          hasActiveFilters
            ? 'Измените поиск или сбросьте фильтры.'
            : 'Они появятся здесь, как только пациенты примут участие в активной акции.'
        "
      >
        <template v-if="hasActiveFilters" #action>
          <UiButton variant="secondary" @click="resetFilters">Сбросить фильтры</UiButton>
        </template>
      </UiEmptyState>
    </div>

    <div v-else ref="queue" :aria-busy="loading" :inert="loading" class="aria-busy:opacity-60">
      <div class="ui-list">
        <div class="lead-grid ui-list-heading hidden py-2.5 @work:grid" aria-hidden="true">
          <span>Пациент / канал</span>
          <span>Подарок и код</span>
          <span>Акция / источник</span>
          <span>Сертификат</span>
          <span>{{ telegramInUse ? 'Этап / чат клиники' : 'Этап' }}</span>
          <span class="text-right">Выдан · МСК</span>
        </div>
        <ul
          class="grid divide-border @max-2xl:divide-y @2xl:@max-work:grid-cols-2 @2xl:@max-work:gap-px @2xl:@max-work:bg-border @work:divide-y"
        >
          <li v-for="lead in leads" :key="lead.opaqueId" class="min-w-0 bg-surface">
            <NuxtLink
              :to="'/admin/leads/' + lead.opaqueId"
              :data-lead="lead.opaqueId"
              class="lead-grid grid grid-cols-[minmax(0,1fr)_auto] gap-y-1.5 px-4 py-3.5 wrap-anywhere focus-visible:-outline-offset-2 hover:bg-canvas"
              :class="{
                'bg-status-danger-bg/60 shadow-[inset_3px_0_var(--surface-status-danger)]':
                  lead.telegramStatus === 'FAILED',
              }"
            >
              <div>
                <p class="font-semibold tabular-nums">{{ guestLabel(lead) }}</p>
                <p class="mt-0.5 text-label text-ink-secondary tabular-nums">
                  <span v-if="lead.customerName && lead.canonicalPhone" class="block">
                    {{ lead.phoneFormatted }}
                  </span>
                  <template v-if="lead.giftChannel">
                    {{
                      !lead.canonicalPhone && !lead.customerName
                        ? 'Без номера'
                        : channelLabels[lead.giftChannel]
                    }}
                  </template>
                  <span class="whitespace-nowrap @work:hidden">
                    {{ lead.giftChannel ? ' · ' : '' }}{{ lead.issuedAtMsk.slice(0, 5) }},
                    {{ lead.issuedAtMsk.slice(12, 17) }}
                  </span>
                </p>
              </div>
              <div class="text-right @max-work:max-w-36 @work:text-left">
                <p class="font-semibold">{{ lead.prizeNominal }}</p>
                <p class="mt-0.5 font-mono text-caption text-ink-secondary @work:text-label">
                  {{ lead.code }}
                </p>
              </div>
              <div class="@max-work:col-span-2 @max-work:text-label @max-work:text-ink-secondary">
                <p>{{ lead.campaignName }}</p>
                <p class="mt-0.5 text-label text-ink-secondary">
                  {{
                    lead.utmSource === 'Не указан'
                      ? 'Источник не указан'
                      : placementName(lead.utmSource)
                  }}
                </p>
              </div>
              <div class="text-right @max-work:col-start-2 @max-work:row-start-3 @work:text-left">
                <CertificateStatus :status="lead.status" />
                <p
                  v-if="lead.status === 'ISSUED'"
                  class="mt-0.5 text-label text-ink-secondary tabular-nums"
                >
                  до {{ lead.expiresAtMsk.slice(0, 10) }}
                </p>
              </div>
              <div class="@max-work:col-start-1 @max-work:row-start-3">
                <span class="sr-only">Этап работы · </span
                >{{ FOLLOW_UP_STATUS_LABELS[lead.followUpStatus] }}
                <p
                  v-if="lead.telegramStatus === 'FAILED'"
                  class="mt-0.5 flex items-center gap-1 text-label font-medium text-status-danger"
                >
                  <AlertTriangle aria-hidden="true" class="size-4 shrink-0" /> Сбой в чате
                </p>
                <p
                  v-else-if="lead.telegramStatus !== 'NONE'"
                  class="mt-0.5 text-label text-ink-secondary"
                >
                  Чат ·
                  {{ formatTelegramDeliveryStatusRu(lead.telegramStatus).label.toLowerCase() }}
                </p>
              </div>
              <div class="hidden text-right tabular-nums @work:block">
                {{ lead.issuedAtMsk.slice(0, 10) }}
                <p class="mt-0.5 text-label text-ink-secondary">
                  {{ lead.issuedAtMsk.slice(12, 17) }}
                </p>
              </div>
            </NuxtLink>
          </li>
        </ul>
      </div>

      <ListPagination v-model="page" :total="total" :total-pages="totalPages" />
    </div>
    <details class="group mt-5 border-y border-border open:pb-4">
      <summary class="ui-disclosure text-body font-semibold text-ink dense:text-data">
        Выгрузить заявки для бухгалтерии
        <ChevronDown
          aria-hidden="true"
          class="size-4 shrink-0 text-ink-secondary transition-transform duration-[var(--duration-fast)] group-open:rotate-180"
        />
      </summary>
      <p class="mb-3 text-label text-ink-secondary">
        Все страницы по текущему фильтру. В файле есть персональные данные, тип приза, стоимость и
        отметка о превышении 4 000 ₽.
      </p>
      <div class="flex flex-wrap gap-2">
        <UiButton variant="secondary" :disabled="exporting" @click="exportFile('csv')">
          <Download aria-hidden="true" class="size-4" />
          <span>Экспорт CSV</span>
        </UiButton>
        <UiButton variant="secondary" :disabled="exporting" @click="exportFile('xlsx')">
          <FileSpreadsheet aria-hidden="true" class="size-4 text-accent" />
          <span>Экспорт XLSX</span>
        </UiButton>
      </div>
    </details>
  </AdminShell>
</template>

<style scoped>
.lead-grid {
  column-gap: 0.75rem;
}

@container (min-width: 57.5rem) {
  .lead-grid {
    grid-template-columns: 1.15fr 1fr 1.7fr 0.9fr 1.1fr 5.75rem;
    /* Cells of one or two lines share the first line, as a table reads; centring dropped
       the one-line «Этап» half a line below its neighbours. */
    align-items: baseline;
    column-gap: 1rem;
    padding-inline: 1.25rem;
  }
}
</style>
