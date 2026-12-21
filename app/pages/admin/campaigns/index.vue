<script setup lang="ts">
import ListPagination from '~/components/admin/ListPagination.vue'
import {
  AlertTriangle,
  Settings2,
  ChartNoAxesColumn,
  Archive,
  CopyPlus,
  Pause,
  Play,
  Plus,
  QrCode,
  MoreHorizontal,
  Square,
} from '@lucide/vue'
import AdminShell from '~/components/admin/AdminShell.vue'
import CampaignShareDialog from '~/components/admin/CampaignShareDialog.vue'
import MechanicPicker from '~/components/admin/MechanicPicker.vue'
import type { Mechanic } from '~~/shared/domain/mechanic'
import PresetPicker from '~/components/admin/PresetPicker.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import UiEmptyState from '~/components/ui/UiEmptyState.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSkeleton from '~/components/ui/UiSkeleton.vue'
import UiMenu, { type MenuItem } from '~/components/ui/UiMenu.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import UiTabs from '~/components/ui/UiTabs.vue'
import { sectorSwatch } from '~~/shared/domain/wheel'
import CampaignCover from '~/components/admin/CampaignCover.vue'
import { extractApiErrorMessage, useStaffAuth } from '~/composables/useStaffAuth'
import { useToast } from '~/composables/useToast'
import {
  formatDateRangeCompact,
  formatRuNumber,
  formatRuPercent,
  type CampaignStatus,
  type PresetId,
} from '~~/shared/constants/presets'
import { suggestSlugFromName } from '~~/shared/domain/audit-labels'
import { createCampaignSchema, type CampaignEditorPayload } from '~~/shared/schemas/campaign'

interface AdminCampaignItem {
  id: string
  editRevision: number
  status: CampaignStatus
  issuanceWindow: 'open' | 'prestart' | 'ended'
  isArchived: boolean
  publishedRevision: number | null
  updatedAtMs: number
  updatedAtLabel: string
  startsAtLabel: string
  endsAtLabel: string
  expiresDisplay: string
  spinsCount: number
  redeemedCount: number
  failedTelegramCount: number
  hasPendingDraft: boolean
  live: Pick<CampaignEditorPayload, 'name' | 'slug'> & {
    mechanic: Mechanic
    presetId: PresetId
    rimStyle?: CampaignEditorPayload['appearance']['rimStyle']
    compareLayouts: boolean
    background: string | null
    allowRespin: boolean
    sectors: Array<
      Pick<
        CampaignEditorPayload['sectors'][number],
        | 'id'
        | 'shortLabel'
        | 'status'
        | 'colorHex'
        | 'featured'
        | 'weight'
        | 'stockCap'
        | 'issuedCount'
        | 'lowStockThreshold'
      >
    >
  }
}

definePageMeta({
  layout: false,
  middleware: ['staff-auth'],
})

useSeoMeta({
  title: 'Акции — Re’Me Clinic',
})

const { publicOrigin } = useStaffAuth()
const toast = useToast()

type CampaignBucket = 'ALL' | CampaignStatus | 'ARCHIVED'
interface CampaignPage {
  campaigns: AdminCampaignItem[]
  counts: Record<CampaignBucket, number>
  total: number
  totalPages: number
  page: number
}
const statusFilter = useState<CampaignBucket>('campaigns:status', () => 'ALL')
const searchQuery = useState('campaigns:search', () => '')
const page = useState('campaigns:page', () => 1)
const returnY = useState('campaigns:scroll', () => 0)
const search = ref(searchQuery.value.trim())
watch(searchQuery, (value, _, clean) => {
  const timer = setTimeout(() => {
    search.value = value.trim()
  }, 220)
  clean(() => clearTimeout(timer))
})
watch(
  [search, statusFilter],
  () => {
    page.value = 1
  },
  { flush: 'sync' }
)
onBeforeRouteLeave((to) => {
  returnY.value = to.path.startsWith('/admin/campaigns/') ? window.scrollY : 0
})
onMounted(() => {
  if (returnY.value)
    requestAnimationFrame(() => window.scrollTo({ top: returnY.value, behavior: 'instant' }))
})
const {
  data: listRes,
  pending: loading,
  error: campaignsError,
  refresh: refreshCampaigns,
} = await useFetch<CampaignPage>('/api/admin/campaigns', {
  query: computed(() => ({ page: page.value, status: statusFilter.value, q: search.value })),
  ...useStaffFetchOptions(),
})

const { data: recentFeed, refresh: refreshRecent } = await useFetch('/api/admin/dashboard/recent', {
  ...useStaffFetchOptions(),
})

watch(listRes, (next) => {
  if (next && next.page !== page.value) page.value = next.page
})
const campaigns = computed(() => listRes.value?.campaigns ?? [])
const counts = computed(() => listRes.value?.counts)

// Create campaign dialog state
const createDialogOpen = ref(false)
const newCampaignName = ref('')
const mechanic = ref<Mechanic>('wheel')
const selectedPresetId = ref<PresetId>('brandbook-olive')
const creatingCampaign = ref(false)

// Share / Tilda / QR dialog state
// The dialog stays mounted after closing so it can animate out and return focus to its trigger.
const shareCampaign = ref<AdminCampaignItem | null>(null)
const shareOpen = ref(false)
function openShare(cmp: AdminCampaignItem) {
  shareCampaign.value = cmp
  shareOpen.value = true
}
const endConfirmCampaign = ref<AdminCampaignItem | null>(null)
/** The name the confirmation shows, kept while the dialog animates out. */
const endConfirmName = ref('')
watch(endConfirmCampaign, (item) => {
  if (item) endConfirmName.value = item.live.name
})
const busyId = ref<string | null>(null)
/** A campaign the restore script paused: resuming it needs a reconciliation first (F-14). */
const restoreReview = ref<{ campaign: AdminCampaignItem; message: string } | null>(null)
const restoreReviewName = ref('')
watch(restoreReview, (item) => {
  if (item) restoreReviewName.value = item.campaign.live.name
})

const hasFailedDeliveries = computed(() => Boolean(recentFeed.value?.hasFailedDeliveries))

const groupedSections = computed(() => {
  const list = campaigns.value
  if (statusFilter.value !== 'ALL') {
    return [{ title: '', list, count: list.length }]
  }
  // A group counts the whole bucket, as its filter tab does, not just the rows on this page.
  const sections = (
    [
      ['Активные', 'ACTIVE'],
      ['На паузе', 'PAUSED'],
      ['Черновики', 'DRAFT'],
      ['Завершённые', 'ENDED'],
    ] as const
  ).map(([title, status]) => ({
    title,
    list: list.filter((c) => c.status === status),
    count: counts.value?.[status],
  }))
  return sections.filter((s) => s.list.length > 0)
})

const filterTabs = computed(
  () =>
    [
      { id: 'ALL', label: 'Все', count: counts.value?.ALL ?? 0 },
      {
        id: 'ACTIVE',
        label: 'Активные',
        count: counts.value?.ACTIVE ?? 0,
      },
      {
        id: 'PAUSED',
        label: 'На паузе',
        count: counts.value?.PAUSED ?? 0,
      },
      {
        id: 'DRAFT',
        label: 'Черновики',
        count: counts.value?.DRAFT ?? 0,
      },
      {
        id: 'ENDED',
        label: 'Завершённые',
        count: counts.value?.ENDED ?? 0,
      },
      { id: 'ARCHIVED', label: 'Архив', count: counts.value?.ARCHIVED ?? 0 },
    ] as const
)

const hasFilter = computed(() => Boolean(searchQuery.value.trim()) || statusFilter.value !== 'ALL')

/** Of the prizes at or under their own alert threshold, the one with the fewest left. */
function lowStock(cmp: AdminCampaignItem) {
  if (cmp.status !== 'ACTIVE' && cmp.status !== 'PAUSED') return null
  return (
    cmp.live.sectors
      .filter((s) => s.status !== 'ARCHIVED' && s.stockCap !== null)
      .map((s) => ({
        label: s.shortLabel,
        remaining: Math.max(0, (s.stockCap ?? 0) - (s.issuedCount ?? 0)),
        cap: s.stockCap ?? 0,
        threshold: s.lowStockThreshold,
      }))
      .filter((s) => s.remaining <= s.threshold)
      .sort((a, b) => a.remaining - b.remaining)[0] ?? null
  )
}

const stockWarnings = computed(() => new Map(campaigns.value.map((cmp) => [cmp.id, lowStock(cmp)])))

/** Low-stock prizes whose campaign row the current filter or search hides. */
const hiddenLowStock = computed(() => {
  const shown = new Set(campaigns.value.map((c) => c.id))
  return (recentFeed.value?.lowStock ?? []).filter((l) => !shown.has(l.campaignId))
})

function coverColors(cmp: AdminCampaignItem) {
  return cmp.live.sectors.map(sectorSwatch)
}

function openCreateDialog() {
  newCampaignName.value = ''
  mechanic.value = 'wheel'
  selectedPresetId.value = 'brandbook-olive'
  createDialogOpen.value = true
}

async function handleCreateCampaign() {
  if (creatingCampaign.value) return
  creatingCampaign.value = true
  try {
    const cleanName = newCampaignName.value.trim()
    if (cleanName && !createCampaignSchema.shape.name.safeParse(cleanName).success) {
      toast.error(
        'Не удалось создать акцию',
        'Введите от 2 до 120 символов или оставьте название пустым.'
      )
      return
    }
    const suggestedSlug = cleanName
      ? `${suggestSlugFromName(cleanName)}-${Date.now().toString(36).slice(-3)}`
      : undefined

    const res = await $fetch<{ campaign: AdminCampaignItem }>('/api/admin/campaigns', {
      method: 'POST',
      body: {
        mechanic: mechanic.value,
        presetId: selectedPresetId.value,
        ...(cleanName ? { name: cleanName, slug: suggestedSlug } : {}),
      },
    })
    createDialogOpen.value = false
    toast.success('Черновик создан', res.campaign.live.name)
    await navigateTo(`/admin/campaigns/${res.campaign.id}/edit`)
  } catch (err) {
    toast.error('Не удалось создать акцию', extractApiErrorMessage(err))
  } finally {
    creatingCampaign.value = false
  }
}

// A row that moved group or left the filter takes its focused control with it.
function refocusRow(id: string) {
  void nextTick(() => {
    const active = document.activeElement
    if (active && active !== document.body && active.isConnected) return
    const trigger = document.querySelector<HTMLElement>(
      `[data-campaign-row="${CSS.escape(id)}"] button[aria-label^="Ещё действия"]`
    )
    ;(trigger ?? document.getElementById('campaign-search'))?.focus()
  })
}

async function runCampaignAction(
  cmp: AdminCampaignItem,
  action: 'clone' | 'pause' | 'resume' | 'end' | 'archive',
  confirmAfterRestore = false
) {
  if (busyId.value) return
  busyId.value = cmp.id
  try {
    const res = await $fetch<{ campaign: AdminCampaignItem }>(
      `/api/admin/campaigns/${cmp.id}/${action}`,
      {
        method: 'POST',
        body:
          action === 'archive'
            ? { archived: !cmp.isArchived }
            : action === 'end'
              ? { editRevision: cmp.editRevision }
              : confirmAfterRestore
                ? { confirmAfterRestore: true }
                : undefined,
      }
    )
    endConfirmCampaign.value = null
    restoreReview.value = null
    if (action === 'clone') {
      statusFilter.value = 'DRAFT'
      search.value = searchQuery.value = ''
      page.value = 1
      // Reactive filters start a refresh after the update. Reuse it for focus restoration.
      await nextTick()
    }
    await Promise.all([
      refreshCampaigns({ dedupe: action === 'clone' ? 'defer' : 'cancel' }),
      refreshRecent(),
    ])
    if (action !== 'clone') refocusRow(cmp.id)
    if (action === 'clone') {
      await nextTick()
      document
        .querySelector<HTMLElement>(`[data-campaign-row="${CSS.escape(res.campaign.id)}"] a`)
        ?.focus()
      toast.success('Акция дублирована', `Создан черновик «${res.campaign.live.name}»`)
    } else if (action === 'pause') {
      toast.info('Акция поставлена на паузу', cmp.live.name)
    } else if (action === 'resume') {
      toast.success('Акция возобновлена', cmp.live.name)
    } else if (action === 'end') {
      toast.info(
        'Акция завершена',
        'Новые выдачи остановлены, выданные сертификаты действуют до своего срока.'
      )
    } else {
      toast.info(
        res.campaign.isArchived ? 'Перемещено в архив' : 'Восстановлено из архива',
        cmp.live.name
      )
    }
  } catch (err) {
    const code = (err as { data?: { error?: { code?: string } } }).data?.error?.code
    if (action === 'resume' && code === 'RESTORE_REVIEW_REQUIRED') {
      restoreReview.value = { campaign: cmp, message: extractApiErrorMessage(err) }
      return
    }
    if (action === 'end' && (err as { statusCode?: number }).statusCode === 409) {
      endConfirmCampaign.value = null
      await refreshCampaigns()
    }
    toast.error('Операция не выполнена', extractApiErrorMessage(err))
  } finally {
    busyId.value = null
  }
}

function resetFilters() {
  search.value = searchQuery.value = ''
  statusFilter.value = 'ALL'
}

// Frequent actions stay visible on the row; the rest live in «Ещё» with text labels.
function rowMenu(cmp: AdminCampaignItem): MenuItem[] {
  const busy = busyId.value === cmp.id
  const live = cmp.status === 'ACTIVE' || cmp.status === 'PAUSED'
  const items: MenuItem[] = []
  if (live) {
    items.push(
      cmp.status === 'ACTIVE'
        ? { id: 'pause', label: 'Поставить на паузу', icon: Pause, disabled: busy }
        : {
            id: 'resume',
            label: cmp.isArchived ? 'Вернуть и возобновить' : 'Возобновить',
            icon: Play,
            disabled: busy,
          }
    )
  }
  items.push({ id: 'clone', label: 'Дублировать', icon: CopyPlus, disabled: busy })
  if (cmp.isArchived || cmp.status !== 'ACTIVE') {
    items.push({
      id: 'archive',
      label: cmp.isArchived ? 'Восстановить из архива' : 'В архив',
      icon: Archive,
      disabled: busy,
    })
  }
  if (live) {
    items.push({
      id: 'end',
      label: 'Завершить…',
      icon: Square,
      tone: 'danger',
      separatorBefore: true,
      disabled: busy,
    })
  }
  return items
}

function onRowMenu(cmp: AdminCampaignItem, id: string) {
  if (id === 'end') endConfirmCampaign.value = cmp
  else if (id === 'pause' || id === 'resume' || id === 'clone' || id === 'archive') {
    void runCampaignAction(cmp, id)
  }
}
</script>

<template>
  <AdminShell active-section="campaigns" page-title="Акции">
    <template #actions>
      <UiButton variant="primary" @click="openCreateDialog">
        <Plus aria-hidden="true" class="size-4" />
        <span>Новая акция</span>
      </UiButton>
    </template>

    <!-- Keep search and filters in place when a warning appears. -->
    <div class="ui-filter-bar">
      <UiTabs
        v-model="statusFilter"
        :items="[...filterTabs]"
        variant="segmented"
        size="sm"
        class="@max-work:hidden"
        aria-label="Фильтр статуса акций"
      />
      <UiSelect
        class="min-w-0 @work:hidden"
        aria-label="Статус акций"
        :model-value="statusFilter"
        :options="filterTabs.map((t) => ({ value: t.id, label: t.label + ' (' + t.count + ')' }))"
        @update:model-value="statusFilter = $event as CampaignBucket"
      />
      <UiInput
        id="campaign-search"
        v-model="searchQuery"
        :maxlength="160"
        type="search"
        aria-label="Поиск по названию или адресу акции"
        placeholder="Поиск по названию…"
        class="min-w-0 flex-1 @work:max-w-72"
      />
    </div>
    <div
      v-if="hasFailedDeliveries || hiddenLowStock.length"
      class="mt-4 flex flex-wrap items-center gap-x-5 rounded-control border border-status-warning-border bg-status-warning-bg px-3.5 text-body text-status-warning"
    >
      <NuxtLink
        v-if="hiddenLowStock.length"
        :to="'/admin/campaigns/' + hiddenLowStock[0]!.campaignId + '/edit'"
        class="inline-flex min-h-11 items-center gap-2 font-medium underline underline-offset-4"
      >
        <AlertTriangle class="size-4 shrink-0" aria-hidden="true" /> Заканчиваются призы:
        {{ hiddenLowStock[0]!.campaignName }}
        <template v-if="hiddenLowStock.length > 1"> и ещё {{ hiddenLowStock.length - 1 }}</template>
      </NuxtLink>
      <NuxtLink
        v-if="hasFailedDeliveries"
        to="/admin/leads?tg=failed"
        class="inline-flex min-h-11 items-center gap-2 font-medium underline underline-offset-4"
      >
        <AlertTriangle class="size-4 shrink-0" aria-hidden="true" /> Сбои отправки в Telegram
      </NuxtLink>
    </div>

    <!-- Loading skeleton mirrors the row grid. -->
    <div
      v-if="loading && !listRes"
      class="mt-5 divide-y divide-border overflow-hidden rounded-card border border-border bg-surface"
    >
      <div
        v-for="n in 3"
        :key="n"
        class="grid grid-cols-1 items-center gap-x-5 gap-y-2 p-4 sm:grid-cols-[1fr_auto] @work:grid-cols-[minmax(0,1fr)_minmax(13rem,22%)_19rem]"
      >
        <div class="flex items-center gap-3 sm:col-span-2 sm:gap-4 @work:col-span-1">
          <UiSkeleton
            height-class="h-14 sm:h-16"
            width-class="w-16 sm:w-24"
            rounded-class="rounded-control"
          />
          <div class="space-y-2">
            <UiSkeleton height-class="h-4" width-class="w-[min(40vw,14rem)]" />
            <UiSkeleton height-class="h-3" width-class="w-36" />
          </div>
        </div>
        <UiSkeleton height-class="h-8" width-class="w-40" />
        <UiSkeleton height-class="h-11 dense:h-9" width-class="w-full sm:w-72" />
      </div>
    </div>

    <UiEmptyState
      v-else-if="campaignsError"
      class="mt-5"
      tone="danger"
      title="Не удалось загрузить список акций"
      description="Проверьте соединение и попробуйте ещё раз."
    >
      <template #action>
        <UiButton variant="secondary" @click="refreshCampaigns()">Повторить</UiButton>
      </template>
    </UiEmptyState>

    <!-- Empty State -->
    <div v-else-if="campaigns.length === 0" class="mt-5">
      <UiEmptyState
        :title="hasFilter ? 'Акции не найдены' : 'Акций пока нет'"
        :description="
          hasFilter
            ? 'Попробуйте другое название или сбросьте фильтры.'
            : 'Создайте первую акцию, чтобы настроить подарки и получить ссылку для пациентов.'
        "
      >
        <template v-if="hasFilter" #action>
          <UiButton variant="secondary" @click="resetFilters">Сбросить фильтры</UiButton>
        </template>
      </UiEmptyState>
    </div>

    <!-- One grid for every row: columns line up across the whole list. -->
    <div v-else class="mt-5 space-y-6" :aria-busy="loading">
      <section v-for="group in groupedSections" :key="group.title || 'flat'">
        <div v-if="group.title" class="mb-2 flex items-baseline gap-2">
          <h2 class="text-body font-semibold text-ink">{{ group.title }}</h2>
          <span class="text-caption text-ink-secondary tabular-nums">{{
            group.count ?? group.list.length
          }}</span>
        </div>

        <div
          class="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface"
        >
          <div
            v-for="cmp in group.list"
            :key="cmp.id"
            :data-campaign-row="cmp.id"
            class="grid grid-cols-1 items-center gap-x-5 gap-y-2 p-4 max-sm:pb-2 sm:grid-cols-[1fr_auto] @work:grid-cols-[minmax(0,1fr)_minmax(13rem,22%)_auto] @work:py-4"
          >
            <div class="flex min-w-0 items-center gap-3 sm:col-span-2 sm:gap-4 @work:col-span-1">
              <CampaignCover
                :mechanic="cmp.live.mechanic"
                :preset-id="cmp.live.presetId"
                :rim="cmp.live.rimStyle"
                :background="cmp.live.background"
                :colors="coverColors(cmp)"
                class="rounded-control h-14 w-16 sm:h-16 sm:w-24 @max-[17rem]:hidden"
              />
              <div class="min-w-0 flex-1">
                <!-- Padding with a matching negative margin gives the name a 44px target without moving it. -->
                <NuxtLink
                  :to="`/admin/campaigns/${cmp.id}/edit`"
                  class="-my-2.5 block py-2.5 text-body font-semibold text-ink hover:text-accent"
                  :title="cmp.live.name"
                >
                  <span class="line-clamp-3 wrap-anywhere text-pretty sm:line-clamp-2">{{
                    cmp.live.name
                  }}</span>
                </NuxtLink>
                <p
                  v-if="
                    (cmp.status === 'ACTIVE' || cmp.status === 'PAUSED') &&
                    cmp.issuanceWindow === 'ended'
                  "
                  class="text-label text-status-warning"
                >
                  Срок выдачи истёк
                </p>
                <p
                  v-else-if="cmp.status === 'ACTIVE' && cmp.issuanceWindow === 'prestart'"
                  class="text-label text-ink-secondary"
                >
                  Выдача начнётся {{ cmp.startsAtLabel }}&nbsp;МСК
                </p>
                <p
                  v-else-if="
                    cmp.status === 'ACTIVE' && (cmp.live.compareLayouts || cmp.live.allowRespin)
                  "
                  class="my-0.5 text-label text-pretty text-ink-secondary"
                >
                  <span v-if="cmp.live.compareLayouts">Сравнение 50/50</span>
                  <span v-if="cmp.live.compareLayouts && cmp.live.allowRespin"> · </span>
                  <span v-if="cmp.live.allowRespin">Есть вторая попытка</span>
                </p>
                <p v-if="cmp.hasPendingDraft" class="text-label font-medium text-status-warning">
                  Есть неопубликованные правки
                </p>
                <div class="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-caption">
                  <span
                    v-if="cmp.publishedRevision && cmp.hasPendingDraft"
                    class="text-ink-secondary"
                    >Версия {{ cmp.publishedRevision }}</span
                  >
                  <p class="text-ink-secondary tabular-nums">
                    {{ formatDateRangeCompact(cmp.startsAtLabel, cmp.endsAtLabel) }}
                    <span v-if="cmp.startsAtLabel.includes('.') || cmp.endsAtLabel.includes('.')">
                      · МСК</span
                    >
                  </p>
                  <NuxtLink
                    v-if="cmp.failedTelegramCount > 0"
                    :to="{ path: '/admin/leads', query: { campaignId: cmp.id, tg: 'failed' } }"
                    class="inline-flex min-h-11 items-center text-status-danger underline underline-offset-2 dense:min-h-9"
                  >
                    Сбои Telegram: {{ cmp.failedTelegramCount }}
                  </NuxtLink>
                </div>
              </div>
            </div>

            <!-- One result line; a warning only when a prize is about to run out. -->
            <div class="min-w-0 text-data tabular-nums">
              <p v-if="cmp.status === 'DRAFT' && cmp.spinsCount === 0" class="text-ink-secondary">
                Ещё не опубликована
              </p>
              <NuxtLink
                v-else
                :to="{ path: '/admin/analytics', query: { campaignId: cmp.id, period: 'all' } }"
                :title="
                  cmp.spinsCount
                    ? 'Доля погашений · ' +
                      formatRuPercent((100 * cmp.redeemedCount) / cmp.spinsCount)
                    : 'Открыть аналитику'
                "
                class="inline-flex min-h-11 items-center gap-2 rounded-sm text-ink-secondary hover:text-accent dense:min-h-9"
              >
                <ChartNoAxesColumn aria-hidden="true" class="size-4 shrink-0" />
                <span>
                  <span class="sr-only">Аналитика акции «{{ cmp.live.name }}» за всё время. </span>
                  Погашено
                  <strong class="font-semibold text-ink">{{
                    formatRuNumber(cmp.redeemedCount)
                  }}</strong>
                  из {{ formatRuNumber(cmp.spinsCount) }}
                </span>
              </NuxtLink>
              <p
                v-if="stockWarnings.get(cmp.id)"
                class="mt-0.5 flex items-center gap-1.5 text-label font-medium text-status-warning"
              >
                <AlertTriangle aria-hidden="true" class="size-3.5 shrink-0" />
                <span v-if="stockWarnings.get(cmp.id)!.remaining === 0">
                  Приз «{{ stockWarnings.get(cmp.id)!.label }}» разобран
                </span>
                <span v-else>
                  «{{ stockWarnings.get(cmp.id)!.label }}»: осталось
                  {{ stockWarnings.get(cmp.id)!.remaining }} из
                  {{ stockWarnings.get(cmp.id)!.cap }}
                </span>
              </p>
            </div>

            <div
              class="-mx-2 flex items-center justify-between gap-1 border-t border-surface-subtle pt-1 sm:justify-end sm:border-0 sm:pt-0 max-sm:*:px-1.5 max-sm:*:text-data @max-[17rem]:*:px-0.5"
            >
              <UiButton variant="ghost" :to="`/admin/campaigns/${cmp.id}/edit`">
                <Settings2 aria-hidden="true" class="hidden size-4 sm:block" />
                Настроить
              </UiButton>
              <UiButton variant="ghost" @click="openShare(cmp)">
                <QrCode aria-hidden="true" class="size-4 @max-[19rem]:hidden" />
                <span>Ссылка<span class="@max-[17rem]:sr-only"> и Tilda</span></span>
              </UiButton>
              <UiMenu label="Ещё" :items="rowMenu(cmp)" @select="(id) => onRowMenu(cmp, id)">
                <template #trigger>
                  <UiButton
                    variant="ghost"
                    icon-only
                    :aria-label="`Ещё действия: ${cmp.live.name}`"
                  >
                    <MoreHorizontal aria-hidden="true" class="size-4" />
                  </UiButton>
                </template>
              </UiMenu>
            </div>
          </div>
        </div>
      </section>
      <ListPagination
        v-if="listRes"
        v-model="page"
        :total="listRes.total"
        :total-pages="listRes.totalPages"
      />
    </div>

    <UiDialog
      v-model:open="createDialogOpen"
      :dismissible="!creatingCampaign"
      title="Новая акция Re’Me Clinic"
      mobile-sheet
      size="lg"
    >
      <form class="space-y-4" @submit.prevent="handleCreateCampaign">
        <UiInput
          v-model="newCampaignName"
          label="Название акции"
          optional-label="необязательно"
          :maxlength="120"
          placeholder="Попадёт в адрес акции"
        />

        <MechanicPicker v-model="mechanic" />
        <div>
          <span class="mb-2 block text-label font-medium text-ink-secondary"> Оформление </span>
          <PresetPicker v-model="selectedPresetId" :mechanic="mechanic" />
        </div>
      </form>

      <template #footer>
        <UiButton
          class="max-sm:hidden"
          variant="secondary"
          :disabled="creatingCampaign"
          @click="createDialogOpen = false"
          >Отмена</UiButton
        >
        <UiButton
          class="max-sm:w-full"
          variant="primary"
          :loading="creatingCampaign"
          @click="handleCreateCampaign"
        >
          <Plus aria-hidden="true" class="size-4" />
          <span>Создать черновик</span>
        </UiButton>
      </template>
    </UiDialog>

    <!-- End Campaign Safety Confirmation -->
    <UiDialog
      :open="Boolean(endConfirmCampaign)"
      :dismissible="!busyId"
      :title="`Завершить акцию «${endConfirmName}»?`"
      size="sm"
      @update:open="(v) => !v && (endConfirmCampaign = null)"
    >
      <p class="text-body text-ink-secondary">
        Возобновить акцию будет нельзя. Выданные сертификаты останутся действительными до конца
        своего срока.
        <template v-if="endConfirmCampaign?.status === 'ACTIVE'">
          Для временной остановки выберите «Поставить на паузу».
        </template>
      </p>
      <p v-if="endConfirmCampaign?.hasPendingDraft" class="mt-3 text-body font-medium text-ink">
        Черновик с неопубликованными изменениями будет удалён.
      </p>
      <template #footer>
        <UiButton variant="secondary" :disabled="!!busyId" @click="endConfirmCampaign = null">
          Отмена
        </UiButton>
        <UiButton
          variant="danger"
          :loading="Boolean(busyId)"
          @click="endConfirmCampaign && runCampaignAction(endConfirmCampaign, 'end')"
        >
          Завершить акцию
        </UiButton>
      </template>
    </UiDialog>

    <!-- Resume after a restore from backup: the operator confirms the reconciliation. -->
    <UiDialog
      :open="Boolean(restoreReview)"
      :dismissible="!busyId"
      :title="`Возобновить «${restoreReviewName}»?`"
      size="sm"
      @update:open="(v) => !v && (restoreReview = null)"
    >
      <p class="text-body text-ink-secondary">{{ restoreReview?.message }}</p>
      <p class="mt-3 text-body text-ink">
        Возобновляйте, только если остатки призов и выданные после копии сертификаты уже сверены.
      </p>
      <template #footer>
        <UiButton variant="secondary" :disabled="!!busyId" @click="restoreReview = null">
          Отмена
        </UiButton>
        <UiButton
          variant="primary"
          :loading="Boolean(busyId)"
          @click="restoreReview && runCampaignAction(restoreReview.campaign, 'resume', true)"
        >
          Сверено, возобновить
        </UiButton>
      </template>
    </UiDialog>

    <!-- Shared Tilda, Link & QR Dialog -->
    <CampaignShareDialog
      v-if="shareCampaign"
      v-model:open="shareOpen"
      :campaign-id="shareCampaign.id"
      :campaign-name="shareCampaign.live.name"
      :slug="shareCampaign.live.slug"
      :updated-at-ms="shareCampaign.updatedAtMs"
      :public-origin="publicOrigin"
      :is-published="shareCampaign.status !== 'DRAFT'"
    />
  </AdminShell>
</template>
