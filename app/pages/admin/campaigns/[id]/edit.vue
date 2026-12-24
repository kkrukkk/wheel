<script setup lang="ts">
import { giftLabels } from '~~/shared/domain/gift-delivery'
import {
  campaignPreview,
  campaignPreviewSectors,
  editorIssuanceEndMs,
  firstScreenLabel,
} from '~/utils/campaignPreview'
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  History,
  Monitor,
  MoreHorizontal,
  Play,
  QrCode,
  Save,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
} from '@lucide/vue'
import CampaignShareDialog from '~/components/admin/CampaignShareDialog.vue'
import PreviewStageFrame, {
  type PreviewViewport,
} from '~/components/campaign/PreviewStageFrame.vue'
import UiBadge from '~/components/ui/UiBadge.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import UiMenu, { type MenuItem } from '~/components/ui/UiMenu.vue'
import { mechanicLabels } from '~~/shared/domain/mechanic'
import UiTabs from '~/components/ui/UiTabs.vue'
import { extractApiErrorMessage, useStaffAuth } from '~/composables/useStaffAuth'
import { useToast } from '~/composables/useToast'
import type {
  CampaignViewModel,
  EntitlementStatus,
  PublicScreenState,
} from '~~/shared/constants/presets'
import { formatCampaignStatusRu } from '~~/shared/domain/audit-labels'
import {
  DRAFT_SAVE_BLOCKERS,
  LIVE_DRAFT_SAVE_BLOCKERS,
  validateCampaignConfig,
  type ValidationIssue,
  type ValidationTab,
} from '~~/shared/domain/campaign-validation'
import {
  editorIssueAt,
  editorIssueFromValidation,
  editorIssueFromZod,
  issueForMechanic,
  parseEditorPath,
  type EditorIssue,
  type FieldIssueLike,
} from '~~/shared/domain/field-errors'
import { evaluateContrast, pickAccessibleInk } from '~~/shared/domain/wcag'
import { eventDayLabel, inviteEvent } from '~~/shared/domain/invite'
import { formatMskDateRu } from '~~/shared/domain/msk'
import { pluralRu } from '~~/shared/domain/typography'
import { campaignChanges } from '~~/shared/domain/campaign-changes'
import CampaignChanges from '~/components/admin/editor/CampaignChanges.vue'
import VersionHistory from '~/components/admin/editor/VersionHistory.vue'
import { campaignEditorPayloadSchema } from '~~/shared/schemas/campaign'
import { sectorKey, toolButton } from '~/utils/editorControls'
import type { UploadTarget } from '~/utils/editorMedia'
import CertificateSettings from '~/components/admin/editor/CertificateSettings.vue'
import CampaignBasics from '~/components/admin/editor/CampaignBasics.vue'
import PrizeEditor from '~/components/admin/editor/PrizeEditor.vue'
import AppearanceEditor from '~/components/admin/editor/AppearanceEditor.vue'
import ContactSettings from '~/components/admin/editor/ContactSettings.vue'
import { useCampaignDraft } from '~/composables/useCampaignDraft'
import type { AdminCampaignDetailResponse } from '~~/shared/schemas/campaign'

definePageMeta({
  layout: false,
  middleware: ['staff-auth'],
})

const route = useRoute()
const { publicOrigin } = useStaffAuth()
const toast = useToast()
const campaignId = computed(() => String(route.params.id))

const { data: detailRes, error: loadError } = await useFetch<AdminCampaignDetailResponse>(
  () => `/api/admin/campaigns/${campaignId.value}`,
  {
    ...useStaffFetchOptions(),
  }
)

if (!detailRes.value) {
  const missing = loadError.value?.statusCode === 404
  throw createError({
    statusCode: missing ? 404 : 503,
    message: missing ? 'Акция не найдена' : 'Не удалось загрузить акцию',
    fatal: true,
  })
}

const {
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
} = useCampaignDraft(detailRes)
const historyOpen = ref(false)
const noChange = computed(
  () =>
    isLiveCampaign.value &&
    !!serverMeta.value &&
    !campaignChanges(serverMeta.value.live, draft.value).length
)

useSeoMeta({
  title: computed(() => `Настройка акции: ${draft.value.name} — Re’Me Clinic`),
})

// Preview & workbench state
const previewRef = ref<InstanceType<typeof PreviewStageFrame> | null>(null)
const viewport = ref<PreviewViewport>('iphone')
// Short laptop windows fit a compact phone at a much more legible scale.
const phoneOnly = ref(false)
const compactPhone = ref(false)
const previewViewport = computed<PreviewViewport>(() =>
  !phoneOnly.value && viewport.value === 'desktop'
    ? 'desktop'
    : compactPhone.value
      ? '360'
      : 'iphone'
)
const screenState = ref<PublicScreenState>('wheel')
const contactOpen = ref(false)
watch([() => draft.value.appearance.pageLayout, () => draft.value.appearance.mechanic], () => {
  contactOpen.value = false
  testSpinWonId.value = null
  screenState.value = 'wheel'
  // Only the wheel draws a taken prize, and an unfinished test must not outlive its layout.
  if (draft.value.appearance.mechanic !== 'wheel') simulateDepleted.value = false
  previewRef.value?.resetTest()
})
const previewResultStatus = ref<EntitlementStatus>('ISSUED')
const simulateDepleted = ref(false)

const testSpinWonId = ref<string | null>(null)
const certificateSectorId = ref('')
const previewIndex = computed(() =>
  Math.max(
    0,
    activeSectors.value.findIndex((sector) => sectorKey(sector) === certificateSectorId.value)
  )
)
const previewPrizeId = computed(() => {
  const sector = activeSectors.value[previewIndex.value]
  return sector ? sectorKey(sector) : ''
})
const nextCertificateButton = ref<HTMLButtonElement | null>(null)
const browsingCertificates = computed(
  () =>
    activeTab.value === 'result' &&
    screenState.value === 'result' &&
    !testSpinWonId.value &&
    activeSectors.value.length > 1
)
function showCertificate(id: string) {
  previewRef.value?.resetTest()
  previewCertificate(id)
  if (window.matchMedia('(width < 64rem)').matches) {
    mobilePane.value = 'preview'
    void nextTick(() => nextCertificateButton.value?.focus({ preventScroll: true }))
  }
}
function stepCertificate(delta: number) {
  const list = activeSectors.value
  const sector = list[(previewIndex.value + delta + list.length) % list.length]
  if (sector) previewCertificate(sectorKey(sector))
}
function showCertificateStatus(status: EntitlementStatus) {
  previewResultStatus.value = status
  screenState.value = 'result'
}
function previewCertificate(id: string) {
  testSpinWonId.value = null
  certificateSectorId.value = id
  screenState.value = 'result'
}

const mobilePane = ref<'settings' | 'preview'>('settings')
watch(mobilePane, () => toast.dismissConfirmations())
const settingsPane = ref<HTMLElement | null>(null)
const activeTab = ref<ValidationTab>('campaign')
const appearanceActive = computed(() => activeTab.value === 'appearance')
// Prepare the thumbnail grids during browser idle time, outside SSR and the first click.
const appearanceReady = ref(false)
onNuxtReady(() => {
  appearanceReady.value = true
})

// Progressive disclosure toggles (common settings open, advanced collapsed by default)
const campaignAdvancedOpen = ref(false)
const sectorAdvancedOpen = ref(false)
const appearanceAdvancedOpen = ref(false)
const legalAdvancedOpen = ref(false)
// An ended campaign is read, not edited: its advanced settings are shown open, since the
// disabled fieldset also disables the buttons that would open them.
watch(
  () => serverMeta.value?.status === 'ENDED',
  (ended) => {
    if (!ended) return
    campaignAdvancedOpen.value = sectorAdvancedOpen.value = true
    appearanceAdvancedOpen.value = legalAdvancedOpen.value = true
  },
  { immediate: true }
)

const shareDialogOpen = ref(false)
/** The same dialog also confirms the first publication: a toast would be gone under it. */
const justPublished = ref(false)
watch(shareDialogOpen, (open) => {
  if (!open) justPublished.value = false
})
const reviewList = ref<HTMLElement | null>(null)
const livePublishConfirmOpen = ref(false)
const uploadingMedia = ref(false)
const busy = computed(() => saving.value || publishing.value || uploadingMedia.value)
const uploadSection = ref<'background' | 'branding' | 'sector'>()
const uploadError = ref<string | null>(null)

watch(serializedDraft, () => {
  if (serverIssues.value.length) serverIssues.value = []
})

// Unsaved-changes browser & route guard
const warnBeforeLeaving = computed(() => hasUnsavedChanges.value || uploadingMedia.value)
function handleBeforeUnload(e: BeforeUnloadEvent) {
  if (!warnBeforeLeaving.value) return
  e.preventDefault()
  e.returnValue = ''
}

function saveShortcut(event: KeyboardEvent) {
  if (
    !(event.ctrlKey || event.metaKey) ||
    event.altKey ||
    event.shiftKey ||
    (event.code !== 'KeyS' && event.key.toLowerCase() !== 's') ||
    event.defaultPrevented ||
    event.isComposing
  )
    return
  // Inside the editor the shortcut never opens the browser's «Save page», even when there is
  // nothing to save (an ended campaign is read-only).
  event.preventDefault()
  if (
    serverMeta.value?.status !== 'ENDED' &&
    !event.repeat &&
    !document.querySelector('[role="dialog"], [role="alertdialog"]')
  ) {
    void handleSaveDraft()
  }
}

let phoneQuery: MediaQueryList | null = null
let compactPhoneQuery: MediaQueryList | null = null
function syncPhoneViewport() {
  phoneOnly.value = !!phoneQuery?.matches
  compactPhone.value = !!compactPhoneQuery?.matches
}

onMounted(() => {
  phoneQuery = window.matchMedia('(max-width: 639.98px)')
  compactPhoneQuery = window.matchMedia('(width < 390px), (height < 780px)')
  syncPhoneViewport()
  phoneQuery.addEventListener('change', syncPhoneViewport)
  compactPhoneQuery.addEventListener('change', syncPhoneViewport)
  window.addEventListener('beforeunload', handleBeforeUnload)
  window.addEventListener('keydown', saveShortcut)
})

onBeforeUnmount(() => {
  phoneQuery?.removeEventListener('change', syncPhoneViewport)
  compactPhoneQuery?.removeEventListener('change', syncPhoneViewport)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  window.removeEventListener('keydown', saveShortcut)
})

function confirmLeave() {
  if (!warnBeforeLeaving.value) return true
  return window.confirm('Есть несохранённые изменения. Покинуть страницу без сохранения?')
}
onBeforeRouteLeave(confirmLeave)
// Another campaign opens in the same route (history, a link): its draft would replace this one.
onBeforeRouteUpdate((to, from) => (to.params.id === from.params.id ? true : confirmLeave()))

const existingSectorsById = computed(() => {
  const m = new Map<string, { issuedCount: number }>()
  for (const s of serverMeta.value?.live.sectors ?? []) {
    if (s.id) m.set(s.id, { issuedCount: s.issuedCount ?? 0 })
  }
  return m
})

const readiness = computed(() =>
  validateCampaignConfig(draft.value, {
    availableBots: serverMeta.value?.availableBots,
    dataRetentionDays: serverMeta.value?.dataRetentionDays,
    currentSlug: serverMeta.value?.live.slug,
    published: isLiveCampaign.value,
    existingSectorsById: existingSectorsById.value,
    liveEvent:
      isLiveCampaign.value && serverMeta.value
        ? inviteEvent(serverMeta.value.live.appearance)
        : null,
  })
)

// The schema the server parses with, run on the draft: its problems block saving as well.
const sectorNameOf = (index: number) => draft.value.sectors[index]?.shortLabel
const schemaIssues = computed<EditorIssue[]>(() => {
  const parsed = campaignEditorPayloadSchema.safeParse(draft.value)
  return parsed.success
    ? []
    : parsed.error.issues.map((issue) =>
        issueForMechanic(
          editorIssueFromZod(issue as FieldIssueLike, sectorNameOf),
          draft.value.appearance.mechanic
        )
      )
})

/** One problem per field: the schema and the readiness check can both catch the same one. */
function uniqueIssues(list: EditorIssue[]) {
  const seen = new Set<string>()
  return list.filter((issue) => {
    if (!issue.target) return true
    const key = `${issue.target}:${issue.sectorIndex ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
const toEditorIssue = (issue: ValidationIssue) =>
  issueForMechanic(editorIssueFromValidation(issue, sectorNameOf), draft.value.appearance.mechanic)
const publishBlockers = computed(() =>
  uniqueIssues([...schemaIssues.value, ...readiness.value.issues.map(toEditorIssue)])
)
const saveBlockers = computed(() => {
  const codes = isLiveCampaign.value ? LIVE_DRAFT_SAVE_BLOCKERS : DRAFT_SAVE_BLOCKERS
  return uniqueIssues([
    ...schemaIssues.value,
    ...readiness.value.issues.filter((issue) => codes.has(issue.code)).map(toEditorIssue),
  ])
})
// One field problem goes straight to its field; several are listed first.
const publishNeedsList = computed(
  () =>
    publishBlockers.value.length > 1 ||
    (publishBlockers.value.length === 1 && !publishBlockers.value[0]!.target)
)

// Fields show their problem only after a save or publish attempt, then follow every edit live.
const errorScope = ref<'none' | 'save' | 'publish'>('none')
const serverIssues = ref<EditorIssue[]>([])
const visibleIssues = computed(() => [
  ...serverIssues.value,
  ...(errorScope.value === 'publish'
    ? publishBlockers.value
    : errorScope.value === 'save'
      ? saveBlockers.value
      : []),
])
function fieldError(target: string, sectorIndex?: number) {
  return (
    visibleIssues.value.find(
      (issue) =>
        issue.target === target && (sectorIndex === undefined || issue.sectorIndex === sectorIndex)
    )?.text ?? null
  )
}

const activeSectors = computed(() => draft.value.sectors.filter((s) => s.status !== 'ARCHIVED'))
const prizeCount = computed(() => {
  const count = activeSectors.value.length
  return count + ' ' + pluralRu(count, 'подарок', 'подарка', 'подарков')
})

/** How the campaign will run, as short parts joined by dots in the publish summaries. */
const invitation = computed(() => draft.value.appearance.mechanic === 'invite')
const quiz = computed(() => draft.value.appearance.mechanic === 'quiz')
const summaryParts = computed(() => {
  if (invitation.value) {
    const event = inviteEvent(draft.value.appearance)
    const gift = activeSectors.value.length === 1 ? activeSectors.value[0]!.shortLabel : ''
    return [mechanicLabels.invite, event ? eventDayLabel(event) : gift || prizeCount.value]
  }
  return drawParts.value
})
const drawParts = computed(() => [
  mechanicLabels[draft.value.appearance.mechanic],
  quiz.value
    ? draft.value.appearance.quiz.length +
      ' ' +
      pluralRu(draft.value.appearance.quiz.length, 'вопрос', 'вопроса', 'вопросов')
    : firstScreenLabel(draft.value.appearance),
  ...(draft.value.appearance.giftMethod === 'phone'
    ? []
    : [giftLabels[draft.value.appearance.giftMethod]]),
  prizeCount.value,
])
const publishSummary = computed(() => [
  ...summaryParts.value,
  ...(invitation.value || quiz.value
    ? []
    : [draft.value.appearance.allowRespin ? '2\u00a0попытки' : '1\u00a0попытка']),
])
const firstPublishSummary = computed(() => [
  ...summaryParts.value,
  issuanceEnd.value
    ? 'до ' + formatMskDateRu(issuanceEnd.value) + ' включительно'
    : 'без даты окончания',
])

/** Advisory warnings of the open tab, shown above its settings. */
const tabWarnings = computed(() =>
  readiness.value.warnings
    .filter((w) => (w.tab === 'form' ? 'campaign' : w.tab) === activeTab.value)
    .map(toEditorIssue)
)
const tabsNeedingFixes = computed(
  () =>
    new Set(publishBlockers.value.map((issue) => (issue.tab === 'form' ? 'campaign' : issue.tab)))
)

const minSectorContrast = computed(() => {
  if (activeSectors.value.length === 0) {
    return { ...evaluateContrast('#1F1D1A', '#FFFFFF'), label: '' }
  }
  return activeSectors.value
    .map((s) => ({
      ...evaluateContrast(pickAccessibleInk(s.colorHex, '#1F1D1A', '#FAF8F4'), s.colorHex),
      label: s.shortLabel,
    }))
    .sort((a, b) => a.ratio - b.ratio)[0]!
})

const issuanceEnd = computed(() => editorIssuanceEndMs(draft.value))

// Depleted prizes can still have valid certificates even when the wheel hides them.
const previewDraft = computed(() =>
  screenState.value === 'result'
    ? { ...draft.value, exhaustedSectorMode: 'MARK_DEPLETED' as const }
    : draft.value
)
// Keep wedge geometry and text measurements stable while typing the headline or editing the form.
const previewSectors = computed(() =>
  campaignPreviewSectors(previewDraft.value, simulateDepleted.value)
)
const previewCampaignModel = computed<CampaignViewModel>(() =>
  campaignPreview(
    previewDraft.value,
    campaignId.value,
    serverMeta.value?.status ?? 'DRAFT',
    previewSectors.value
  )
)

function onTabChange(val: string) {
  const next = val as ValidationTab
  const tab = next === 'form' ? 'campaign' : next
  // Reset the shared scroller before swapping panels. Validation can then reveal its own field.
  if (tab !== activeTab.value && settingsPane.value) settingsPane.value.scrollTop = 0
  activeTab.value = tab
  contactOpen.value = next === 'form' && draft.value.appearance.pageLayout === 'spin_first'
  if (next === 'result') {
    previewCertificate(editingSectorId.value || testSpinWonId.value || previewPrizeId.value)
  } else {
    testSpinWonId.value = null
    screenState.value = 'wheel'
    // Cancel an unfinished test, but keep the idle preview and its measured SVG labels.
    if (previewRef.value?.testActive) previewRef.value.resetTest()
  }
  editingSectorId.value = null
}

const customBackground = ref<string | null>(null)
const media = reactive({ uploadingMedia, uploadSection, uploadError, handleMediaUpload })
async function handleMediaUpload(e: Event, target: UploadTarget) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return

  uploadSection.value =
    typeof target === 'object' ? 'sector' : target === 'background' ? 'background' : 'branding'
  uploadError.value = null
  uploadingMedia.value = true
  try {
    const fd = new FormData()
    fd.append('file', file)
    const res = await $fetch<{ path: string; width: number; height: number }>('/api/admin/media', {
      method: 'POST',
      body: fd,
      timeout: 60_000,
    })
    if (target === 'background') {
      customBackground.value = res.path
      draft.value.appearance.backgroundImagePath = res.path
    } else if (target === 'logo') {
      draft.value.appearance.logoImagePath = res.path
    } else if (target === 'og') {
      draft.value.appearance.ogImagePath = res.path
    } else {
      if (!draft.value.sectors.includes(target.sector)) return
      target.sector[target.field] = res.path
    }
    toast.success('Изображение загружено', `${res.width}×${res.height}`)
  } catch (err) {
    uploadError.value = extractApiErrorMessage(
      err,
      'Не удалось загрузить файл. Разрешены только PNG, JPG и WebP до 5 МБ.'
    )
  } finally {
    uploadingMedia.value = false
  }
}

function runTestSpin() {
  contactOpen.value = false
  screenState.value = 'wheel'
  testSpinWonId.value = null
  nextTick(() => previewRef.value?.triggerTestSpin())
}

function handleSpinComplete(payload: { sectorId: string }) {
  testSpinWonId.value = payload.sectorId
  previewResultStatus.value = 'ISSUED'
  screenState.value = 'result'
}

const testSpinButton = ref<InstanceType<typeof UiButton> | null>(null)

function handleResetResult() {
  contactOpen.value = false
  testSpinWonId.value = null
  screenState.value = 'wheel'
  // «Сбросить тест» disappears with the result: hand focus to the button that starts a new one.
  void nextTick(() => {
    if (document.activeElement === document.body)
      (testSpinButton.value?.$el as HTMLElement | undefined)?.focus()
  })
}

// Disclosures that hide a field: a jump opens the one its field sits in.
const campaignAdvancedFields = new Set(['slug', 'redemptionHardCutoffDate', 'cooldownDays'])
const sectorAdvancedFields = new Set([
  'sectors.shortSublabel',
  'sectors.serviceLine',
  'sectors.codePrefix',
  'sectors.staticCode',
  'sectors.resultHeadlineOverride',
  'sectors.resultDescriptionOverride',
  'sectors.lowStockThreshold',
])
/** The question of «Подбор» whose answers are open for editing. */
const openQuestion = ref<number | null>(null)
let jumpingToField = false
const isJumping = () => jumpingToField

function editPrize(id: string) {
  const sectorIndex = draft.value.sectors.findIndex((sector) => sectorKey(sector) === id)
  if (sectorIndex >= 0)
    void focusEditorField({ tab: 'sectors', target: 'sectors.shortLabel', sectorIndex })
}

/** Opens the tab, prize and disclosure an issue lives in, then focuses its field. */
async function focusEditorField(
  issue: Pick<EditorIssue, 'tab' | 'target' | 'sectorIndex' | 'formFieldIndex'>
) {
  mobilePane.value = 'settings'
  if (activeTab.value !== issue.tab) onTabChange(issue.tab)
  const target = issue.target ?? ''
  if (campaignAdvancedFields.has(target)) campaignAdvancedOpen.value = true
  const question = /^appearance\.quiz\.(\d+)/.exec(target)?.[1]
  if (question) openQuestion.value = Number(question)
  if (
    ['appearance.subtitle', 'appearance.metaTitle', 'appearance.metaDescription'].includes(target)
  )
    appearanceAdvancedOpen.value = true
  if (target.startsWith('legal.')) legalAdvancedOpen.value = true
  if (sectorAdvancedFields.has(target)) sectorAdvancedOpen.value = true
  const sector =
    issue.sectorIndex === undefined ? undefined : draft.value.sectors[issue.sectorIndex]
  if (sector) editingSectorId.value = sectorKey(sector)
  else if (issue.tab === 'sectors') editingSectorId.value = null
  jumpingToField = true
  await nextTick()
  jumpingToField = false
  if (issue.formFieldIndex !== undefined) {
    const id = draft.value.form.fields[issue.formFieldIndex]?.id ?? ''
    const details = document.querySelector(`[data-field-row="${CSS.escape(id)}"] details`)
    if (details instanceof HTMLDetailsElement) details.open = true
  }
  const host = target
    ? document.querySelector<HTMLElement>(`[data-field="${CSS.escape(target)}"]`)
    : null
  const control = host?.matches('input, textarea, select, button')
    ? host
    : (host?.querySelector<HTMLElement>('input, textarea, select') ??
      host?.querySelector<HTMLElement>('button'))
  if (!control) return
  control.focus({ preventScroll: true })
  control.scrollIntoView({ block: 'center' })
}

/** The server's own findings (a taken address, a race with another editor) point at fields too. */
function reportServerError(err: unknown, title: string) {
  if (conflict.value) return
  const data = (
    err as { data?: { error?: { details?: unknown }; data?: { error?: { details?: unknown } } } }
  )?.data
  const details = data?.error?.details ?? data?.data?.error?.details
  const first = Array.isArray(details)
    ? (details[0] as Record<string, unknown> | undefined)
    : undefined
  const message = extractApiErrorMessage(err)
  let issue: EditorIssue | null = null
  if (first && typeof first.code === 'string' && typeof first.tab === 'string') {
    issue = toEditorIssue(first as unknown as ValidationIssue)
  } else if (first && typeof first.path === 'string') {
    const fieldMessage =
      typeof first.message === 'string' && first.message.trim() ? first.message : message
    issue = issueForMechanic(
      editorIssueAt('SERVER', parseEditorPath(first.path), 'campaign', fieldMessage, sectorNameOf),
      draft.value.appearance.mechanic
    )
  }
  toast.error(title, issue?.summary ?? message)
  if (!issue) return
  serverIssues.value = [issue]
  void focusEditorField(issue)
}

async function handleSaveDraft() {
  if (busy.value || serverMeta.value?.status === 'ENDED' || !hasUnsavedChanges.value) {
    return
  }
  const blocker = saveBlockers.value[0]
  if (blocker) {
    errorScope.value = 'save'
    toast.error('Не удалось сохранить', blocker.summary)
    void focusEditorField(blocker)
    return
  }
  const saveToDraft = isLiveCampaign.value
  // Disabling the fieldset during a shortcut save blurs the active control.
  const active = document.activeElement
  const control =
    active instanceof HTMLElement && settingsPane.value?.contains(active) ? active : null
  saving.value = true
  try {
    await save()
    errorScope.value = 'none'
    toast.success(
      saveToDraft ? 'Черновик правок сохранён' : 'Изменения сохранены',
      saveToDraft ? 'Гости увидят правки после кнопки «Опубликовать».' : draft.value.name
    )
  } catch (err) {
    reportServerError(err, 'Не удалось сохранить')
  } finally {
    saving.value = false
    await nextTick()
    if (control?.isConnected && document.activeElement === document.body && !conflict.value) {
      control.focus({ preventScroll: true })
    }
  }
}

// Below 1024px the bar keeps Save and Publish visible; rare actions fold into «Ещё».
const headerMenu = computed<MenuItem[]>(() => [
  { id: 'share', label: 'Ссылка и Tilda', icon: QrCode },
  ...(isLiveCampaign.value
    ? [{ id: 'history', label: 'История публикаций', icon: History, disabled: busy.value }]
    : []),
  ...(serverMeta.value?.hasPendingDraft
    ? [
        {
          id: 'discard',
          label: 'Отменить правки',
          icon: RotateCcw,
          separatorBefore: true,
          tone: 'danger' as const,
          disabled: busy.value,
        },
      ]
    : []),
])

function onHeaderMenu(id: string) {
  if (id === 'history') historyOpen.value = true
  if (id === 'share') shareDialogOpen.value = true
  if (id === 'discard') askDiscard()
}

// Discarding drops the server draft and unsaved edits at once, so it confirms first.
const discardConfirmOpen = ref(false)
const pageHeading = ref<HTMLElement | null>(null)
const editorMainId = useId()
const settingsPaneId = useId()
let discarded = false

function askDiscard() {
  discarded = false
  discardConfirmOpen.value = true
}

async function handleDiscardDraft() {
  if (busy.value) return
  saving.value = true
  discarded = false
  try {
    await discard()
    errorScope.value = 'none'
    // The «Отменить правки» button is gone with the draft: focus lands on the page heading.
    discarded = true
    discardConfirmOpen.value = false
    toast.info('Черновик правок отменён', 'Восстановлена текущая опубликованная версия.')
  } catch (err) {
    if (conflict.value) discardConfirmOpen.value = false
    else toast.error('Не удалось отменить правки', extractApiErrorMessage(err))
  } finally {
    saving.value = false
  }
}

function openIssue(issue: EditorIssue) {
  errorScope.value = 'publish'
  void focusEditorField(issue)
}

function handlePublishAttempt() {
  if (serverMeta.value?.status === 'ENDED' || busy.value) return
  const blocker = publishBlockers.value[0]
  if (blocker) {
    errorScope.value = 'publish'
    if (publishNeedsList.value) {
      mobilePane.value = 'settings'
      onTabChange('result')
      void nextTick(() => {
        if (settingsPane.value) settingsPane.value.scrollTop = 0
        reviewList.value?.querySelector('button')?.focus({ preventScroll: true })
      })
    } else void focusEditorField(blocker)
    return
  }
  if (noChange.value) return
  livePublishConfirmOpen.value = true
}

async function commitPublish() {
  if (busy.value) return
  const status = serverMeta.value?.status
  publishing.value = true
  try {
    await publish()
    errorScope.value = 'none'
    livePublishConfirmOpen.value = false
    previewRef.value?.resetTest()
    if (status === 'PAUSED') {
      toast.success(
        'Изменения опубликованы',
        'Акция остаётся на паузе: возобновите её в списке акций, когда будете готовы.'
      )
    } else if (status === 'ACTIVE') {
      toast.success(
        'Изменения опубликованы',
        `Страница открыта: ${publicOrigin.value}/c/${serverMeta.value?.live.slug}`
      )
    } else {
      // A new campaign needs its link first: hand over the address and the QR at once.
      justPublished.value = true
      shareDialogOpen.value = true
    }
  } catch (err) {
    livePublishConfirmOpen.value = false
    reportServerError(err, 'Не удалось опубликовать')
  } finally {
    publishing.value = false
  }
}

const duplicating = ref(false)
async function handleDuplicateEnded() {
  if (duplicating.value) return
  duplicating.value = true
  try {
    const res = await $fetch<AdminCampaignDetailResponse>(
      `/api/admin/campaigns/${campaignId.value}/clone`,
      { method: 'POST' }
    )
    toast.success('Создан новый черновик', res.campaign.live.name)
    await navigateTo(`/admin/campaigns/${res.campaign.id}/edit`)
  } catch (err) {
    toast.error('Не удалось дублировать', extractApiErrorMessage(err))
  } finally {
    duplicating.value = false
  }
}

const workbenchTabs = computed(() =>
  [
    { id: 'campaign', label: 'Предложение', compactLabel: 'Акция' },
    { id: 'sectors', label: 'Подарки', compactLabel: 'Подарки', count: activeSectors.value.length },
    { id: 'appearance', label: 'Оформление', compactLabel: 'Стиль' },
    { id: 'result', label: 'Проверка', compactLabel: 'Проверка' },
  ].map((tab) => ({
    ...tab,
    attention: tabsNeedingFixes.value.has(tab.id as Exclude<ValidationTab, 'form'>),
  }))
)

const lifecycleOptions = computed<Array<{ id: PublicScreenState | 'contact'; label: string }>>(
  () => [
    { id: 'wheel', label: 'Старт' },
    ...(draft.value.appearance.pageLayout === 'spin_first'
      ? [
          {
            id: 'contact' as const,
            label:
              draft.value.appearance.giftMethod === 'phone'
                ? 'Контактная форма'
                : 'Получение подарка',
          },
        ]
      : []),
    { id: 'result', label: 'Сертификат' },
    { id: 'prestart', label: 'До старта' },
    { id: 'paused', label: 'Пауза' },
    { id: 'ended', label: 'Завершена' },
    { id: 'exhausted', label: 'Подарки разобраны' },
    { id: 'already-participated', label: 'Повторное участие' },
    { id: 'maintenance', label: 'Недоступна' },
  ]
)
const currentView = computed(() =>
  screenState.value === 'wheel' && contactOpen.value ? 'contact' : screenState.value
)
const screenLabel = computed(
  () => lifecycleOptions.value.find((o) => o.id === currentView.value)?.label
)
const previewViewItems = computed<MenuItem[]>(() =>
  lifecycleOptions.value.map((option, index) => ({
    ...option,
    checked: currentView.value === option.id,
    radio: true,
    heading: index === 0 ? 'Экран гостя' : undefined,
  }))
)
function onPreviewView(id: string) {
  const option = lifecycleOptions.value.find((item) => item.id === id)
  if (!option) return
  previewRef.value?.resetTest()
  testSpinWonId.value = null
  contactOpen.value = option.id === 'contact'
  screenState.value = option.id === 'contact' ? 'wheel' : option.id
}

const statusBadgeInfo = computed(() => formatCampaignStatusRu(serverMeta.value?.status ?? 'DRAFT'))
</script>

<template>
  <div
    data-campaign-editor
    data-surface="admin"
    class="relative flex h-dvh flex-col overflow-clip bg-surface text-ink antialiased"
  >
    <a
      :href="`#${editorMainId}`"
      class="sr-only z-overlay rounded-control bg-surface font-medium focus:not-sr-only focus:px-4 focus:py-3 focus:absolute focus:top-2 focus:left-4"
    >
      К содержанию
    </a>
    <!-- Command bar. Phones: back, name with a quiet status line, a save icon and «Ещё» in one row,
         then the Settings/Preview switch beside Publish. From 640px it is one row; from 1024px rare actions come out. -->
    <header
      class="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-frame-gutter py-2 md:px-frame-gutter-wide [@media(orientation:landscape)_and_(max-height:32rem)]:py-1"
    >
      <NuxtLink
        to="/admin/campaigns"
        aria-label="Назад к акциям"
        title="Назад к акциям"
        class="-ml-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-control px-2 text-body font-medium text-ink-secondary transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus dense:min-h-9 dense:min-w-9 hover:bg-surface-elevated hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" class="size-5" />
      </NuxtLink>

      <div class="flex min-w-0 flex-1 flex-col lg:flex-row lg:items-center lg:gap-2">
        <h1
          ref="pageHeading"
          tabindex="-1"
          class="min-w-0 line-clamp-1 sm:line-clamp-2 wrap-anywhere rounded-sm text-data sm:leading-tight font-semibold text-ink focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          :title="draft.name"
        >
          {{ draft.name || serverMeta?.live.name || 'Без названия' }}
        </h1>
        <p class="truncate text-caption text-ink-secondary lg:hidden">
          {{ statusBadgeInfo.label
          }}<template v-if="draftStatus">
            · <span class="font-medium text-ink">{{ draftStatus }}</span></template
          >
        </p>
        <span class="flex shrink-0 items-center gap-2 max-lg:hidden">
          <UiBadge :tone="statusBadgeInfo.tone">{{ statusBadgeInfo.label }}</UiBadge>
          <UiBadge v-if="draftStatus" tone="warning">{{ draftStatus }}</UiBadge>
        </span>
      </div>

      <UiButton
        v-if="isLiveCampaign"
        variant="ghost"
        class="max-lg:hidden"
        :disabled="busy"
        @click="historyOpen = true"
      >
        История
      </UiButton>
      <UiButton variant="ghost" class="max-lg:hidden" @click="shareDialogOpen = true">
        <span>Ссылка и Tilda</span>
      </UiButton>
      <UiButton
        v-if="serverMeta?.hasPendingDraft"
        variant="danger-quiet"
        class="max-lg:hidden"
        :disabled="busy"
        @click="askDiscard"
      >
        Отменить правки
      </UiButton>
      <!-- Phones: saving is one icon in the name row; its state reads from the icon and the label. -->
      <UiButton
        v-if="serverMeta?.status !== 'ENDED'"
        variant="ghost"
        icon-only
        class="aria-disabled:cursor-default aria-disabled:text-ink-secondary sm:hidden"
        :loading="saving"
        :aria-label="hasUnsavedChanges ? 'Сохранить черновик' : 'Изменения сохранены'"
        :aria-disabled="!hasUnsavedChanges || busy || undefined"
        @click="handleSaveDraft"
      >
        <Save v-if="hasUnsavedChanges" aria-hidden="true" class="size-[18px]" />
        <Check v-else aria-hidden="true" class="size-[18px]" />
      </UiButton>
      <div class="lg:hidden">
        <UiMenu
          :items="headerMenu"
          label="Ещё"
          aria-label="Ещё действия с акцией"
          :icon="MoreHorizontal"
          icon-only
          align="end"
          @select="onHeaderMenu"
        />
      </div>

      <!-- Phones: a line break, then the view switch and Publish share the second row. -->
      <div class="h-0 basis-full sm:hidden" aria-hidden="true" />
      <div class="min-w-[9rem] flex-1 sm:hidden">
        <UiTabs
          v-model="mobilePane"
          variant="segmented"
          stretch
          :items="[
            { id: 'settings', label: 'Настройки' },
            { id: 'preview', label: 'Превью' },
          ]"
          aria-label="Рабочая область конструктора"
        />
      </div>
      <div class="flex shrink-0 gap-2">
        <!-- Stays focusable when there is nothing to save, so focus is not lost after a save. -->
        <!-- Saved reads as a quiet state, not as a second button; it turns into one on the first edit. -->
        <UiButton
          v-if="serverMeta?.status !== 'ENDED'"
          :variant="hasUnsavedChanges || saving ? 'secondary' : 'ghost'"
          :loading="saving"
          :aria-disabled="!hasUnsavedChanges || busy || undefined"
          aria-keyshortcuts="Control+S Meta+S"
          title="Сохранить черновик (Ctrl+S / ⌘S)"
          class="aria-disabled:cursor-default aria-disabled:text-ink-secondary max-sm:hidden"
          @click="handleSaveDraft"
        >
          <template v-if="!hasUnsavedChanges">
            <Check aria-hidden="true" class="size-4" />
            <span>Сохранено</span>
          </template>
          <template v-else-if="isLiveCampaign">
            <span class="lg:hidden">В черновик</span>
            <span class="max-lg:hidden">Сохранить черновик</span>
          </template>
          <span v-else>Сохранить</span>
        </UiButton>

        <UiButton
          v-if="serverMeta?.status === 'ENDED'"
          variant="primary"
          :loading="duplicating"
          @click="handleDuplicateEnded"
        >
          Дублировать<span class="max-sm:sr-only"> в черновик</span>
        </UiButton>

        <UiButton
          v-else
          variant="primary"
          :loading="publishing"
          :disabled="noChange || saving || uploadingMedia"
          :title="noChange ? 'Нет изменений для публикации' : undefined"
          class="max-sm:px-2 max-sm:text-data"
          @click="handlePublishAttempt"
        >
          <span
            >Опубликовать<span v-if="isLiveCampaign" class="max-lg:sr-only"> изменения</span></span
          >
          <span
            v-if="publishNeedsList && !noChange"
            class="tabular-nums rounded-full bg-accent-ink/15 px-1.5 text-caption"
            ><span class="sr-only">Ошибок </span>{{ publishBlockers.length }}</span
          >
          <span v-if="noChange" class="sr-only">: нет изменений для публикации</span>
        </UiButton>
      </div>
    </header>

    <!-- A view switch, not navigation: segmented and full width, so it never reads as a tab row.
         Phones carry it in the command bar instead. -->
    <div class="shrink-0 border-b border-border px-4 py-2 max-sm:hidden lg:hidden">
      <UiTabs
        v-model="mobilePane"
        variant="segmented"
        stretch
        :items="[
          { id: 'settings', label: 'Настройки' },
          { id: 'preview', label: 'Предпросмотр' },
        ]"
        aria-label="Рабочая область конструктора"
      />
    </div>

    <main :id="editorMainId" tabindex="-1" class="flex min-h-0 flex-1 flex-col lg:flex-row">
      <!-- LEFT PANE: LIVE SHARED PREVIEW + ZERO-DB TEST SPIN -->
      <section
        aria-label="Предпросмотр акции"
        class="min-h-0 min-w-0 flex-1 flex-col border-b border-border lg:w-[53%] lg:flex-none lg:border-r lg:border-b-0 xl:w-[56%]"
        :class="mobilePane === 'preview' ? 'flex' : 'hidden lg:flex'"
      >
        <div
          class="flex shrink-0 flex-wrap items-center gap-2 bg-surface-elevated px-3 py-2 lg:px-5 lg:pt-4 lg:pb-0"
        >
          <!-- On a phone the preview already is a phone: the width switch starts at 640px. -->
          <div
            class="ui-segmented inline-flex bg-border max-sm:hidden"
            role="group"
            aria-label="Устройство предпросмотра"
          >
            <button
              type="button"
              :aria-pressed="viewport === 'desktop'"
              @click="viewport = 'desktop'"
            >
              <Monitor class="size-4" aria-hidden="true" />
              <span class="max-xl:sr-only">Десктоп</span>
            </button>
            <button
              type="button"
              :aria-pressed="viewport === 'iphone'"
              @click="viewport = 'iphone'"
            >
              <Smartphone class="size-4" aria-hidden="true" />
              Смартфон
            </button>
          </div>

          <div
            v-if="browsingCertificates"
            role="group"
            aria-label="Просмотр сертификатов"
            class="flex items-center gap-1 rounded-control bg-border lg:hidden"
          >
            <button
              type="button"
              aria-label="Предыдущий сертификат"
              :class="toolButton"
              @click="stepCertificate(-1)"
            >
              <ChevronLeft class="size-4" aria-hidden="true" />
            </button>
            <span
              class="min-w-12 text-center text-label tabular-nums"
              aria-live="polite"
              aria-atomic="true"
            >
              {{ previewIndex + 1 }} из {{ activeSectors.length }}
              <span class="sr-only">{{ activeSectors[previewIndex]?.fullTitle }}</span>
            </span>
            <button
              ref="nextCertificateButton"
              type="button"
              aria-label="Следующий сертификат"
              :class="toolButton"
              @click="stepCertificate(1)"
            >
              <ChevronRight class="size-4" aria-hidden="true" />
            </button>
          </div>
          <!-- Tools on the bar share the device switch's fill: one quiet row, not white cards. -->
          <UiButton
            ref="testSpinButton"
            :class="{ 'max-lg:hidden': browsingCertificates }"
            variant="tool"
            @click="runTestSpin"
          >
            <Play class="size-4" aria-hidden="true" />
            <span>{{ invitation || quiz ? 'Проверить выдачу' : 'Тестовый розыгрыш' }}</span>
          </UiButton>
          <UiButton
            v-if="testSpinWonId && screenState === 'result'"
            variant="tool"
            icon-only
            aria-label="Сбросить тест"
            @click="handleResetResult"
          >
            <RotateCcw class="size-4" aria-hidden="true" />
          </UiButton>

          <span class="flex-1" aria-hidden="true" />

          <!-- The chosen screen is named beside «Вид» from 640px; a phone keeps it in the name. -->
          <UiMenu label="Вид" :items="previewViewItems" @select="onPreviewView">
            <template #trigger>
              <UiButton variant="tool">
                <SlidersHorizontal aria-hidden="true" class="size-4" />
                <span
                  >Вид<span v-if="currentView !== 'wheel'" class="max-sm:sr-only lg:max-xl:sr-only"
                    >: {{ screenLabel }}</span
                  ></span
                >
              </UiButton>
            </template>
          </UiMenu>
        </div>

        <div class="relative min-h-0 flex-1 overflow-hidden bg-surface-elevated p-2 sm:p-4">
          <!-- The preview stays interactive: its own controls rehearse the guest journey.
               Keyboard users can step over it; on a phone the settings live behind the switch. -->
          <a
            :href="`#${settingsPaneId}`"
            class="sr-only z-overlay rounded-control bg-surface font-medium focus:not-sr-only focus:px-4 focus:py-3 focus:absolute focus:top-2 focus:left-2 max-lg:hidden"
          >
            К настройкам акции
          </a>
          <PreviewStageFrame
            ref="previewRef"
            v-model:contact-open="contactOpen"
            :campaign="previewCampaignModel"
            :viewport="previewViewport"
            :screen-state="screenState"
            :result-status="previewResultStatus"
            :won-sector-id="
              testSpinWonId || (screenState === 'result' ? editingSectorId || previewPrizeId : null)
            "
            :selected-sector-id="editingSectorId"
            @spin-complete="handleSpinComplete"
          />
        </div>

        <div
          v-if="draft.appearance.mechanic === 'wheel' && !minSectorContrast.passesAA"
          class="flex min-h-10 shrink-0 items-center border-t border-border bg-surface px-4 py-1.5 text-caption text-status-danger"
        >
          Подпись подарка «{{ minSectorContrast.label }}» плохо читается на его цвете (контраст
          {{ minSectorContrast.ratio }}:1). Выберите цвет светлее или темнее.
        </div>
      </section>

      <!-- RIGHT PANE: SIMPLIFIED PROGRESSIVE-DISCLOSURE WORKBENCH -->
      <section
        :id="settingsPaneId"
        tabindex="-1"
        class="@container min-h-0 min-w-0 flex-1 flex-col bg-surface focus:outline-none"
        :class="mobilePane === 'settings' ? 'flex' : 'hidden lg:flex'"
      >
        <div class="shrink-0 px-3 xl:px-5">
          <UiTabs
            :model-value="activeTab"
            :items="workbenchTabs"
            wrap
            variant="underline"
            aria-label="Разделы конструктора"
            @update:model-value="onTabChange"
          />
        </div>

        <div
          ref="settingsPane"
          role="region"
          aria-label="Настройки акции"
          class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 lg:[scrollbar-gutter:stable] xl:px-6"
        >
          <!-- An ended campaign is history: its settings stay visible but cannot be changed. -->
          <p
            v-if="serverMeta?.status === 'ENDED'"
            class="mb-5 rounded-control border border-border bg-canvas px-3 py-2.5 text-label text-ink-secondary"
          >
            Акция завершена, её настройки только для просмотра. Чтобы провести похожую, нажмите
            «Дублировать в черновик».
          </p>
          <fieldset
            :disabled="serverMeta?.status === 'ENDED' || saving || publishing"
            class="m-0 min-w-0 border-0 p-0"
          >
            <!-- Advisory warnings of the open tab; they never block saving or publishing. -->
            <ul v-if="tabWarnings.length > 0" class="mb-5 space-y-1.5" aria-label="Предупреждения">
              <li
                v-for="warn in tabWarnings"
                :key="warn.code + warn.text"
                class="flex items-start gap-2 rounded-control border border-status-warning-border bg-status-warning-bg px-3 py-2 text-label text-status-warning"
              >
                <AlertTriangle aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
                <!-- A reminder on the review tab can be about a field of another tab. -->
                <button
                  v-if="warn.tab !== activeTab && warn.target"
                  type="button"
                  class="rounded-control text-left text-pretty underline decoration-status-warning/40 underline-offset-4 hover:decoration-current"
                  @click="focusEditorField(warn)"
                >
                  {{ warn.text }}
                </button>
                <span v-else>{{ warn.text }}</span>
              </li>
            </ul>

            <div v-show="activeTab === 'campaign'" class="space-y-6">
              <CampaignBasics
                v-model="draft"
                v-model:expanded="campaignAdvancedOpen"
                v-model:question="openQuestion"
                :published="isLiveCampaign"
                :field-error="fieldError"
              />
              <ContactSettings
                v-model="draft"
                v-model:expanded="legalAdvancedOpen"
                :field-error="fieldError"
              />
            </div>
            <PrizeEditor
              v-if="activeTab === 'sectors'"
              v-model="draft"
              v-model:expanded="sectorAdvancedOpen"
              v-model:selected="editingSectorId"
              v-model:depleted="simulateDepleted"
              :field-error="fieldError"
              v-bind="media"
              :editing-sector-index="editingSectorIndex"
              :jumping="isJumping"
            />
            <AppearanceEditor
              v-if="appearanceReady || appearanceActive"
              v-show="appearanceActive"
              v-model="draft"
              v-model:expanded="appearanceAdvancedOpen"
              v-model:background="customBackground"
              :active="appearanceActive"
              :field-error="fieldError"
              v-bind="media"
            />
          </fieldset>
          <!-- The certificate tab previews states and prizes even in an ended campaign. -->
          <fieldset :disabled="saving || publishing" class="m-0 min-w-0 border-0 p-0">
            <div v-if="activeTab === 'result'" class="space-y-5">
              <section class="space-y-2 text-body">
                <h2 class="text-body font-semibold">Перед публикацией</h2>
                <div
                  class="rounded-card border p-3 text-data"
                  :class="
                    publishBlockers.length
                      ? 'border-status-warning-border bg-status-warning-bg text-status-warning'
                      : 'border-status-success-border bg-status-success-bg text-status-success'
                  "
                >
                  <h3 class="font-semibold">Параметры акции</h3>
                  <p class="mt-0.5 text-pretty">{{ publishSummary.join('\u00a0· ') }}</p>
                </div>
                <div v-if="publishBlockers.length" ref="reviewList" class="mt-5">
                  <h3 class="text-data font-semibold text-status-danger">
                    Нужно исправить · {{ publishBlockers.length }}
                  </h3>
                  <ul class="mt-1 divide-y divide-border border-b border-border">
                    <li v-for="(issue, index) in publishBlockers" :key="index">
                      <button
                        type="button"
                        class="flex w-full items-center justify-between gap-3 rounded-control px-2 py-3 text-left text-data hover:bg-surface-subtle focus-visible:-outline-offset-2"
                        @click="openIssue(issue)"
                      >
                        <span class="grid min-w-0 gap-0.5 wrap-anywhere">
                          <strong class="font-medium">{{ issue.place }}</strong>
                          <span class="text-label text-ink-secondary">{{ issue.text }}</span>
                        </span>
                        <ChevronRight class="size-4 shrink-0 text-ink-muted" aria-hidden="true" />
                      </button>
                    </li>
                  </ul>
                </div>
              </section>
              <CertificateSettings
                v-model="draft.result"
                :invite="invitation"
                :event="!!inviteEvent(draft.appearance)"
                :sectors="activeSectors"
                :selected="testSpinWonId || previewPrizeId"
                :status="screenState === 'result' ? previewResultStatus : undefined"
                :field-error="fieldError"
                :readonly="serverMeta?.status === 'ENDED'"
                @select="showCertificate"
                @edit="editPrize(sectorKey($event))"
                @status="showCertificateStatus"
              />
            </div>
          </fieldset>
        </div>
      </section>
    </main>

    <VersionHistory
      v-model:open="historyOpen"
      :campaign-id="campaignId"
      :draft="draft"
      :dirty="hasUnsavedChanges"
      @restore="stageVersion"
    />
    <UiDialog
      :open="!!conflict"
      title="Акцию изменили в другой вкладке"
      description="Слева ваши правки, справа сохранённый вариант. Если оставить свои, следующее сохранение заменит правый вариант."
      @update:open="!$event && (conflict = undefined)"
    >
      <CampaignChanges
        v-if="conflict"
        :before="draft"
        :after="conflict.campaign.editor"
        before-label="Ваши правки"
        after-label="Сохранено"
      />
      <template #footer>
        <UiButton variant="secondary" @click="keepMine">Оставить мои правки</UiButton>
        <UiButton @click="loadLatest">Загрузить сохранённую версию</UiButton>
      </template>
    </UiDialog>

    <UiDialog
      v-model:open="livePublishConfirmOpen"
      :dismissible="!publishing"
      :title="
        !isLiveCampaign
          ? serverMeta?.isArchived
            ? 'Вернуть акцию из архива и опубликовать?'
            : 'Опубликовать акцию?'
          : serverMeta?.status === 'PAUSED'
            ? 'Опубликовать изменения в акции на паузе?'
            : 'Опубликовать изменения в активной акции?'
      "
      :description="
        serverMeta?.status === 'PAUSED'
          ? 'Акция останется на паузе. Гости увидят новую версию, когда вы её возобновите.'
          : 'Новые гости сразу увидят эту версию.'
      "
    >
      <p class="text-data font-medium wrap-anywhere text-ink">
        {{ draft.name }} <span class="text-ink-secondary">· /c/{{ draft.slug }}</span>
      </p>
      <CampaignChanges
        v-if="serverMeta && (hasUnsavedChanges || isLiveCampaign)"
        :before-label="isLiveCampaign ? 'Сейчас' : 'В черновике'"
        after-label="После публикации"
        :before="serverMeta.live"
        :after="draft"
      />
      <p v-if="!isLiveCampaign" class="mt-2 text-body text-pretty text-ink-secondary">
        {{ firstPublishSummary.join('\u00a0· ') }}
      </p>
      <p v-else class="pt-3 text-data text-pretty text-ink-secondary">
        Уже выданные сертификаты сохранят свои условия и срок действия.
      </p>
      <template #footer>
        <UiButton
          variant="secondary"
          class="max-sm:px-3"
          :disabled="publishing"
          @click="livePublishConfirmOpen = false"
        >
          Отмена
        </UiButton>
        <UiButton
          variant="primary"
          class="max-sm:grow max-sm:px-3"
          :loading="publishing"
          @click="commitPublish()"
        >
          <span
            >Опубликовать<span class="max-sm:sr-only">{{
              isLiveCampaign ? ' изменения' : ' акцию'
            }}</span></span
          >
        </UiButton>
      </template>
    </UiDialog>

    <!-- While the request runs the draft is already being dropped: the dialog cannot be dismissed. -->
    <UiDialog
      v-model:open="discardConfirmOpen"
      :dismissible="!saving"
      :title="`Отменить правки в акции «${serverMeta?.live.name || draft.name || 'Без названия'}»?`"
      description="Черновик правок и несохранённые изменения удалятся без возможности вернуть их."
      size="sm"
      :return-focus="() => (discarded ? pageHeading : null)"
    >
      <p class="text-body text-ink-secondary">
        Останется текущая опубликованная версия, страница для гостей не изменится.
      </p>
      <template #footer>
        <UiButton variant="secondary" :disabled="saving" @click="discardConfirmOpen = false">
          Оставить правки
        </UiButton>
        <UiButton variant="danger" :loading="saving" @click="handleDiscardDraft">
          Отменить правки
        </UiButton>
      </template>
    </UiDialog>

    <!-- Shared Tilda, Link & QR Dialog -->
    <CampaignShareDialog
      v-model:open="shareDialogOpen"
      :title="justPublished ? 'Акция опубликована' : undefined"
      :campaign-id="campaignId"
      :campaign-name="serverMeta?.live.name ?? draft.name"
      :updated-at-ms="serverMeta?.updatedAtMs"
      :slug="serverMeta?.live.slug ?? draft.slug"
      :public-origin="publicOrigin"
      :is-published="Boolean(serverMeta && serverMeta.status !== 'DRAFT')"
    />
  </div>
</template>
