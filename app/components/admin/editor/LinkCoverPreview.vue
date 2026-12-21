<script setup lang="ts">
import { linkCoverSchema, type CampaignEditorPayload } from '~~/shared/schemas/campaign'
import { campaignPreview } from '~/utils/campaignPreview'
import UiButton from '~/components/ui/UiButton.vue'

const props = defineProps<{ draft: CampaignEditorPayload }>()
const preview = ref('')
const pending = ref(false)
const error = ref('')
const retry = ref(0)

function clearPreview() {
  if (preview.value) URL.revokeObjectURL(preview.value)
  preview.value = ''
}
onBeforeUnmount(clearPreview)

// Project only the cover fields before transport. Editing the message below
// the image does not need to request a new bitmap.
const artwork = computed(() => {
  const { themePreset, appearance, isGuaranteedPrize } = props.draft
  const { sectors } = campaignPreview(props.draft, 'preview', 'DRAFT')
  const parsed = linkCoverSchema.safeParse({
    presetId: themePreset,
    appearance,
    isGuaranteedPrize,
    sectors,
  })
  return parsed.success ? JSON.stringify(parsed.data) : ''
})

watch(
  [artwork, retry],
  ([body], _previous, onCleanup) => {
    error.value = ''
    if (!body) {
      clearPreview()
      pending.value = false
      error.value = 'Проверьте заголовок, кнопку и подарки для обложки.'
      return
    }
    pending.value = true
    const request = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const blob = await $fetch<Blob>('/api/admin/campaigns/cover', {
          method: 'POST',
          body,
          headers: { 'Content-Type': 'application/json' },
          responseType: 'blob',
          signal: request.signal,
        })
        if (request.signal.aborted) return
        clearPreview()
        preview.value = URL.createObjectURL(blob)
      } catch {
        if (request.signal.aborted) return
        clearPreview()
        error.value = 'Не удалось загрузить обложку.'
      } finally {
        if (!request.signal.aborted) pending.value = false
      }
    }, 350)
    onCleanup(() => {
      window.clearTimeout(timer)
      request.abort()
    })
  },
  { immediate: true }
)
</script>

<template>
  <figure class="space-y-2 border-t border-border pt-4">
    <figcaption class="flex items-center justify-between gap-2 font-medium text-ink">
      Обложка ссылки
      <span class="text-caption font-normal text-ink-secondary" role="status">{{
        pending ? 'Обновляем…' : '1200 × 630'
      }}</span>
    </figcaption>
    <div
      class="overflow-hidden rounded-control border border-border bg-surface"
      :aria-busy="pending"
    >
      <div
        class="grid aspect-[1200/630] place-content-center bg-canvas text-center text-label text-ink-secondary"
      >
        <img
          v-if="preview"
          :src="preview"
          width="1200"
          height="630"
          class="block w-full"
          alt="Обложка ссылки из черновика"
        />
        <div v-else-if="error" class="space-y-2 p-3" role="alert">
          <p>{{ error }}</p>
          <UiButton v-if="artwork" variant="secondary" @click="retry++">Повторить</UiButton>
        </div>
      </div>
      <div class="space-y-1 p-3 text-label wrap-anywhere">
        <p class="font-semibold text-ink">
          {{ draft.appearance.metaTitle.trim() || draft.appearance.headline + ' — Re’Me Clinic' }}
        </p>
        <p class="text-pretty text-ink-secondary">
          {{
            draft.appearance.metaDescription.trim() ||
            'Получите подарочный сертификат клиники эстетической медицины Re’Me Clinic.'
          }}
        </p>
      </div>
    </div>
    <p class="text-caption text-pretty text-ink-secondary">
      Так выглядит ссылка в черновике. Гости увидят изменения после публикации.
    </p>
  </figure>
</template>
