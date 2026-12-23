import type { AdminCampaignDetailResponse, CampaignEditorPayload } from '~~/shared/schemas/campaign'
import { StaffActionError } from './useStaffAuth'
import { sectorKey } from '~/utils/editorControls'

export function useCampaignDraft(detailRes: Ref<AdminCampaignDetailResponse | undefined | null>) {
  if (!detailRes.value) throw new Error('Сначала загрузите акцию.')
  const path = '/api/admin/campaigns/' + detailRes.value.campaign.id
  const editingSectorId = ref<string | null>(null)
  const conflict = shallowRef<AdminCampaignDetailResponse>()
  const serverMeta = computed(() => detailRes.value?.campaign ?? null)
  const isLiveCampaign = computed(
    () => serverMeta.value?.status === 'ACTIVE' || serverMeta.value?.status === 'PAUSED'
  )
  const savedDraft = ref(JSON.stringify(detailRes.value.campaign.editor))
  const draft = ref<CampaignEditorPayload>(JSON.parse(savedDraft.value))
  const serializedDraft = computed(() => JSON.stringify(draft.value))
  const hasUnsavedChanges = computed(() => serializedDraft.value !== savedDraft.value)
  const draftStatus = computed(() => {
    if (hasUnsavedChanges.value) return 'Не сохранено'
    return serverMeta.value?.hasPendingDraft ? 'Черновик правок' : ''
  })
  const saving = ref(false)
  const publishing = ref(false)
  const editingSectorIndex = computed(() =>
    editingSectorId.value
      ? draft.value.sectors.findIndex((s) => sectorKey(s) === editingSectorId.value)
      : -1
  )

  /**
   * Saving and publishing rename new prizes (`sec-new-*` → `sec_*`): with `keepOpenPrize` the open
   * editor stays on the same prize by position; otherwise a prize that no longer exists closes it.
   */
  function hydrateFromServer(next: CampaignEditorPayload, keepOpenPrize = false) {
    const openIndex = editingSectorIndex.value
    const sameShape = next.sectors.length === draft.value.sectors.length
    savedDraft.value = JSON.stringify(next)
    draft.value = JSON.parse(savedDraft.value)
    if (editingSectorId.value && editingSectorIndex.value < 0) {
      const same =
        keepOpenPrize && sameShape && openIndex >= 0 ? draft.value.sectors[openIndex] : undefined
      editingSectorId.value = same ? sectorKey(same) : null
    }
  }

  /**
   * Takes the saved version. Edits typed while the request ran stay: then only the ids the server
   * gave new prizes (`sec-new-*` → `sec_*`) are copied, by the position they were sent in.
   */
  function applySaved(next: CampaignEditorPayload, sent: string) {
    if (serializedDraft.value === sent) {
      hydrateFromServer(next, true)
      return
    }
    savedDraft.value = JSON.stringify(next)
    draft.value.editRevision = next.editRevision
    const renamed = new Map<string, string>()
    ;(JSON.parse(sent) as CampaignEditorPayload).sectors.forEach((sector, index) => {
      const savedId = next.sectors[index]?.id
      if (sector.id && savedId && sector.id !== savedId) renamed.set(sector.id, savedId)
    })
    for (const sector of draft.value.sectors) {
      const savedId = sector.id ? renamed.get(sector.id) : undefined
      if (savedId) sector.id = savedId
    }
    const openId = editingSectorId.value ? renamed.get(editingSectorId.value) : undefined
    if (openId) editingSectorId.value = openId
  }

  function stageVersion(previous: CampaignEditorPayload) {
    // Always save against the revision we opened, even if the history lookup saw newer data.
    draft.value = { ...structuredClone(toRaw(previous)), editRevision: draft.value.editRevision }
    editingSectorId.value = null
  }

  function loadLatest() {
    if (!conflict.value) return
    detailRes.value = conflict.value
    hydrateFromServer(conflict.value.campaign.editor)
    conflict.value = undefined
  }

  /**
   * The operator compared both versions and keeps theirs. It takes the revision they have just
   * seen: with the old one every later save would be refused, and the edits could not be saved.
   */
  function keepMine() {
    if (!conflict.value) return
    const { editor } = conflict.value.campaign
    detailRes.value = conflict.value
    savedDraft.value = JSON.stringify(editor)
    draft.value.editRevision = editor.editRevision
    conflict.value = undefined
  }

  async function guarded<T>(operation: () => Promise<T>) {
    try {
      return await operation()
    } catch (error) {
      const body = (
        error as { data?: { error?: { code?: string }; data?: { error?: { code?: string } } } }
      ).data
      if ((body?.error?.code ?? body?.data?.error?.code) === 'STALE_REVISION') {
        conflict.value = await $fetch<AdminCampaignDetailResponse>(path)
      }
      throw error
    }
  }

  async function save() {
    const sent = serializedDraft.value
    const response = await guarded(() =>
      $fetch<AdminCampaignDetailResponse>(path, { method: 'PATCH', body: JSON.parse(sent) })
    )
    detailRes.value = response
    applySaved(response.campaign.editor, sent)
  }
  async function publish() {
    if (hasUnsavedChanges.value) await save()
    if (hasUnsavedChanges.value)
      throw new StaffActionError('Сохранённый вариант изменился. Проверьте новые правки.')
    const sent = serializedDraft.value
    const response = await guarded(() =>
      $fetch<AdminCampaignDetailResponse>(path + '/publish', {
        method: 'POST',
        body: { editRevision: draft.value.editRevision },
      })
    )
    detailRes.value = response
    applySaved(response.campaign.live, sent)
  }
  async function discard() {
    const response = await guarded(() =>
      $fetch<AdminCampaignDetailResponse>(path + '/discard-draft', {
        method: 'POST',
        body: { editRevision: draft.value.editRevision },
      })
    )
    detailRes.value = response
    hydrateFromServer(response.campaign.live)
  }
  return {
    serverMeta,
    isLiveCampaign,
    draft,
    serializedDraft,
    hasUnsavedChanges,
    draftStatus,
    editingSectorId,
    editingSectorIndex,
    saving,
    publishing,
    save,
    publish,
    discard,
    conflict,
    loadLatest,
    keepMine,
    stageVersion,
  }
}
