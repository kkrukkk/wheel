<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { revealInFrame } from '~/utils/fullyVisible'
import type { CampaignViewModel } from '~~/shared/constants/presets'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  campaign: CampaignViewModel
  kind: 'pdn' | 'rules'
  href: string
  certificate?: boolean
}>()
const UiDialog = defineAsyncComponent(() => import('~/components/ui/UiDialog.vue'))
const title = computed(() =>
  props.kind === 'pdn' ? 'Согласие на обработку данных' : 'Правила акции'
)
const open = ref(false)
const requested = ref(false)
const link = useTemplateRef('link')
const content = useTemplateRef('content')
const text = ref('')
const error = ref('')
const previewText = computed(() => props.campaign.previewDocuments?.[props.kind])

function show(event: MouseEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return
  if (!props.campaign.revision && !previewText.value) return
  event.preventDefault()
  requested.value = true
  open.value = true
}

watch(
  () => props.campaign.revision,
  () => {
    open.value = false
  }
)
watch([open, previewText], async ([visible, preview], _, cleanup) => {
  if (!visible) return
  error.value = ''
  text.value = preview || ''
  if (preview !== undefined) return
  const controller = new AbortController()
  cleanup(() => controller.abort())
  try {
    const response = await $fetch<{ text: string }>(
      `/api/public/campaigns/${encodeURIComponent(props.campaign.slug)}/document`,
      {
        query: {
          kind: props.kind,
          revision: props.campaign.revision,
          certificate: props.certificate ? 1 : undefined,
        },
        signal: controller.signal,
        timeout: 8000,
        retry: 0,
      }
    )
    if (!controller.signal.aborted) text.value = response.text
  } catch (err) {
    if (controller.signal.aborted) return
    error.value =
      (err as { statusCode?: number }).statusCode === 409
        ? 'Условия акции изменились. Обновите страницу перед участием.'
        : 'Текст не загрузился. Откройте документ на сайте клиники.'
  }
})
watch(
  [content, text, error],
  ([el]) => {
    const panel = el?.closest<HTMLElement>('[role="dialog"]')
    if (panel) revealInFrame(panel)
  },
  { flush: 'post' }
)
</script>

<template>
  <a
    ref="link"
    v-bind="$attrs"
    :href="href"
    target="_blank"
    rel="noopener noreferrer"
    aria-haspopup="dialog"
    @click.stop="show"
    ><slot
  /></a>
  <UiDialog
    v-if="requested"
    v-model:open="open"
    :title="title"
    mobile-sheet
    :return-focus="() => link"
  >
    <div ref="content" class="text-body leading-relaxed wrap-anywhere">
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-else-if="text" class="whitespace-pre-line">{{ text }}</p>
      <p v-else role="status">Загружаем документ…</p>
    </div>
    <template #footer>
      <a
        :href="href"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex min-h-11 items-center gap-2 text-data underline underline-offset-4"
      >
        Открыть на сайте клиники <ArrowUpRight aria-hidden="true" class="size-4" />
      </a>
    </template>
  </UiDialog>
</template>
