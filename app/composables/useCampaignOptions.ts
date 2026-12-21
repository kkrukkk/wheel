export async function useCampaignOptions() {
  const { data } = await useFetch('/api/admin/campaigns/options', useStaffFetchOptions())
  return computed(() => {
    const list = data.value?.campaigns ?? []
    const counts = new Map<string, number>()
    for (const c of list) counts.set(c.live.name, (counts.get(c.live.name) ?? 0) + 1)
    return [
      { value: 'ALL', label: 'Все акции' },
      ...list.map(({ id, live }) => ({
        value: id,
        label:
          (counts.get(live.name) ?? 0) > 1 && live.slug ? `${live.name} (${live.slug})` : live.name,
      })),
    ]
  })
}
