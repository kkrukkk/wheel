import { hasLeadPeriod } from '~/utils/leadPeriod'
import type { LeadQueueFilters } from './useLeadQueueReturn'
import { leadFilters } from '~~/shared/schemas/admin'

type LocationQuery = ReturnType<typeof useRoute>['query']

// Only non-personal filters can travel in a link. Search stays in memory and POST bodies.
function readLink({ tg, ...query }: LocationQuery): LeadQueueFilters {
  const { data } = leadFilters.safeParse({
    ...query,
    tgFailed: tg === 'failed' ? '1' : query.tgFailed,
  })
  return {
    invalidLink: !data || 'search' in query || (tg !== undefined && tg !== 'failed'),
    campaignId: data?.campaignId ?? 'ALL',
    statusFilter: data?.status ?? 'ALL',
    followUpFilter: data?.followUpStatus ?? 'ALL',
    visitedOnly: !!data?.visited,
    onlyTgFailed: !!data?.tgFailed,
    period: { dateBy: data?.dateBy ?? 'issued', from: data?.from, to: data?.to },
  }
}

export function useLeadFilters() {
  const route = useRoute()
  const returnQueue = useLeadQueueReturn()
  const saved =
    !Object.keys(route.query).length || route.fullPath === returnQueue.value?.sourcePath
      ? returnQueue.value
      : null
  returnQueue.value = null

  const filters = reactive(saved?.filters ?? readLink(route.query))
  const { campaignId, statusFilter, followUpFilter, visitedOnly, onlyTgFailed, period } =
    toRefs(filters)
  const mobileFiltersOpen = ref(saved?.filtersOpen ?? false)
  const search = ref(saved?.search ?? '')
  const debouncedSearch = ref(search.value.trim())
  const page = ref(saved?.page ?? 1)
  const status = computed(() =>
    period.value.dateBy === 'redeemed' ? 'REDEEMED' : statusFilter.value
  )

  onBeforeRouteLeave((to) => {
    if (to.name !== 'admin-leads-opaqueId') return
    returnQueue.value = {
      sourcePath: route.fullPath,
      selectedId: String(to.params.opaqueId),
      search: search.value,
      filters: { ...filters },
      page: page.value,
      filtersOpen: mobileFiltersOpen.value,
      scrollY: window.scrollY,
    }
  })
  watch(search, (value, _, onCleanup) => {
    const timer = setTimeout(() => {
      debouncedSearch.value = value.trim()
      page.value = 1
    }, 260)
    onCleanup(() => clearTimeout(timer))
  })

  function loadFilters(q: LocationQuery) {
    Object.assign(filters, readLink(q))
    search.value = ''
    debouncedSearch.value = ''
    page.value = 1
  }
  onBeforeRouteUpdate((to) => loadFilters(to.query))

  function resetFilters() {
    if (Object.keys(route.query).length) return navigateTo('/admin/leads', { replace: true })
    loadFilters({})
  }

  watch([campaignId, status, followUpFilter, visitedOnly, onlyTgFailed, period], () => {
    page.value = 1
  })

  const hiddenFilterCount = computed(
    () =>
      [campaignId.value, status.value, followUpFilter.value].filter((value) => value !== 'ALL')
        .length
  )
  const hasPeriod = computed(() => hasLeadPeriod(period.value))
  const hasActiveFilters = computed(() =>
    Boolean(
      search.value ||
      hiddenFilterCount.value ||
      visitedOnly.value ||
      onlyTgFailed.value ||
      hasPeriod.value
    )
  )

  const queryParams = computed(() => ({
    search: debouncedSearch.value || undefined,
    campaignId: campaignId.value !== 'ALL' ? campaignId.value : undefined,
    status: status.value !== 'ALL' ? status.value : undefined,
    followUpStatus: followUpFilter.value !== 'ALL' ? followUpFilter.value : undefined,
    visited: visitedOnly.value ? '1' : undefined,
    tgFailed: onlyTgFailed.value ? '1' : undefined,
    ...period.value,
    page: page.value,
    pageSize: 20,
  }))

  return {
    saved,
    ...toRefs(filters),
    mobileFiltersOpen,
    search,
    status,
    page,
    queryParams,
    resetFilters,
    hasPeriod,
    hasActiveFilters,
    hiddenFilterCount,
  }
}
