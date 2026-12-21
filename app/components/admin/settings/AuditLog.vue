<script setup lang="ts">
import UiSelect from '~/components/ui/UiSelect.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiEmptyState from '~/components/ui/UiEmptyState.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSkeleton from '~/components/ui/UiSkeleton.vue'
import UiTabs from '~/components/ui/UiTabs.vue'
import {
  formatAuditActionRu,
  formatAuditCategoryRu,
  formatAuditEntityRu,
} from '~~/shared/domain/audit-labels'

interface AuditEntryDTO {
  id: number
  category: 'CONFIG' | 'ENTITLEMENT' | 'ACCESS' | 'AUTH'
  action: string
  actorName: string
  actorRole: string
  entityType: string
  entityId: string
  entityLabel: string
  campaignName: string | null
  ownAccount: boolean
  reason: string
  timestampMsk: string
}

const auditCategory = ref('ALL')
const auditSearch = ref('')
const auditCategoryTabs = [
  { id: 'ALL', label: 'Все' },
  { id: 'ENTITLEMENT', label: 'Сертификаты' },
  { id: 'CONFIG', label: 'Акции и настройки' },
  { id: 'AUTH', label: 'Вход и сотрудники' },
  { id: 'ACCESS', label: 'Выгрузки и данные' },
]

// Query the server once typing pauses, as the lead list does.
const appliedSearch = ref('')
let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(auditSearch, (value) => {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => (appliedSearch.value = value.trim()), 260)
})
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})

const PAGE = 80
const MAX_ROWS = 1000
const auditLimit = ref(PAGE)
watch([auditCategory, appliedSearch], () => (auditLimit.value = PAGE))
const auditQuery = computed(() => ({
  category: auditCategory.value !== 'ALL' ? auditCategory.value : undefined,
  search: appliedSearch.value || undefined,
  limit: auditLimit.value,
}))
const filtersActive = computed(() => auditCategory.value !== 'ALL' || !!auditSearch.value.trim())
function resetFilters() {
  auditCategory.value = 'ALL'
  auditSearch.value = ''
  appliedSearch.value = ''
}

const {
  data: auditRes,
  pending: auditLoading,
  error: auditError,
  refresh: refreshAudit,
} = useFetch<{ entries: AuditEntryDTO[] }>('/api/admin/audit-logs', {
  ...useStaffFetchOptions(),
  lazy: true,
  method: 'POST',
  body: auditQuery,
  server: false,
})
const auditEntries = computed(() => auditRes.value?.entries ?? [])
</script>
<template>
  <section class="mt-5 space-y-4">
    <div class="ui-filter-bar @max-[24rem]:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      <UiTabs
        v-model="auditCategory"
        :items="auditCategoryTabs"
        variant="segmented"
        size="sm"
        class="@max-work:hidden"
        aria-label="Категория событий"
      />
      <UiSelect
        v-model="auditCategory"
        class="@work:hidden"
        aria-label="Категория событий"
        :options="auditCategoryTabs.map((t) => ({ value: t.id, label: t.label }))"
      />
      <UiInput
        v-model="auditSearch"
        type="search"
        :maxlength="200"
        aria-label="Поиск по журналу действий"
        placeholder="Поиск"
        title="Поиск по акции, коду или сотруднику"
        class="min-w-0 flex-1"
      />
    </div>

    <div
      v-if="auditLoading && !auditRes"
      class="space-y-2 rounded-card border border-border bg-surface p-4"
      role="status"
      aria-label="Загрузка журнала"
    >
      <UiSkeleton v-for="n in 4" :key="n" height-class="h-9" />
    </div>
    <UiEmptyState
      v-else-if="auditError"
      tone="danger"
      title="Не удалось загрузить журнал действий"
      description="Проверьте соединение и попробуйте ещё раз."
    >
      <template #action>
        <UiButton variant="secondary" @click="refreshAudit()">Повторить</UiButton>
      </template>
    </UiEmptyState>
    <UiEmptyState v-else-if="auditEntries.length === 0" title="Записей нет">
      <template v-if="filtersActive" #action>
        <UiButton variant="secondary" @click="resetFilters">Сбросить фильтры</UiButton>
      </template>
    </UiEmptyState>
    <div v-else :aria-busy="auditLoading" class="ui-list">
      <table class="block w-full table-fixed border-collapse text-left lg:table" role="table">
        <thead class="sr-only lg:not-sr-only lg:table-header-group" role="rowgroup">
          <tr role="row" class="ui-list-heading">
            <th scope="col" role="columnheader" class="w-[15%] py-2.5 pr-3 pl-5 font-medium">
              Время (МСК)
            </th>
            <th scope="col" role="columnheader" class="w-[20%] px-3 py-2.5 font-medium">Событие</th>
            <th scope="col" role="columnheader" class="w-[17%] px-3 py-2.5 font-medium">
              Сотрудник
            </th>
            <th scope="col" role="columnheader" class="px-3 py-2.5 font-medium">Объект</th>
            <th scope="col" role="columnheader" class="w-[19%] py-2.5 pr-5 pl-3 font-medium">
              Комментарий
            </th>
          </tr>
        </thead>
        <tbody class="block divide-y divide-border lg:table-row-group" role="rowgroup">
          <tr
            v-for="e in auditEntries"
            :key="e.id"
            class="grid grid-cols-1 gap-y-1 p-4 align-top wrap-anywhere lg:table-row lg:p-0"
            role="row"
          >
            <td
              role="cell"
              class="text-label text-ink-secondary tabular-nums lg:py-3 lg:pr-3 lg:pl-5"
            >
              {{ e.timestampMsk.slice(0, 10) }}
              <span class="lg:block">{{ e.timestampMsk.slice(12) }}</span>
            </td>
            <td role="cell" class="min-w-0 lg:px-3 lg:py-3">
              <span class="font-semibold text-ink" :title="formatAuditCategoryRu(e.category)">{{
                formatAuditActionRu(e.action)
              }}</span>
            </td>
            <td role="cell" class="min-w-0 wrap-anywhere text-ink lg:px-3 lg:py-3">
              {{ e.actorName }}
            </td>
            <td role="cell" class="text-label text-ink-secondary lg:px-3 lg:py-3">
              <span :class="{ 'font-medium text-ink': e.campaignName }">
                {{ e.ownAccount ? 'Собственный аккаунт' : formatAuditEntityRu(e.entityType) }}
                <template v-if="e.entityLabel && !e.ownAccount"> {{ e.entityLabel }}</template>
              </span>
              <span v-if="e.campaignName" class="mt-0.5 block">{{ e.campaignName }}</span>
            </td>
            <td
              role="cell"
              class="text-label text-ink-secondary lg:py-3 lg:pr-5 lg:pl-3"
              :class="{ 'max-lg:sr-only': !e.reason }"
            >
              <span v-if="e.reason" class="lg:hidden">Комментарий · </span>{{ e.reason || '—' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <template v-if="auditEntries.length >= auditLimit">
      <UiButton
        v-if="auditLimit < MAX_ROWS"
        variant="secondary"
        :loading="auditLoading"
        @click="auditLimit = Math.min(MAX_ROWS, auditLimit + PAGE)"
      >
        Показать ещё
      </UiButton>
      <p v-else class="text-label text-ink-secondary">
        Показаны последние {{ MAX_ROWS }} записей. Уточните поиск, чтобы найти более ранние.
      </p>
    </template>
  </section>
</template>
