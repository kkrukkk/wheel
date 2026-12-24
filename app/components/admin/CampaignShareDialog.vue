<script setup lang="ts">
import { campaignTag } from '~~/shared/domain/attribution'
import { ArrowRight, Check, Code2, Copy, Download, ExternalLink, QrCode } from '@lucide/vue'
import QrCodeSvg from '~/components/ui/QrCodeSvg.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import { CAMPAIGN_PLACEMENTS, LINK_CHANNELS } from '~~/shared/constants/placements'
import UiTabs from '~/components/ui/UiTabs.vue'
import { copyTextSafely } from '~/utils/clipboard'
import {
  buildCampaignPublicUrl,
  buildTildaInlineSnippet,
  buildTildaUtmPassthroughSnippet,
} from '~~/shared/domain/tilda'

const props = withDefaults(
  defineProps<{
    open: boolean
    title?: string
    campaignId: string
    campaignName: string
    slug: string
    publicOrigin: string
    isPublished: boolean
    updatedAtMs?: number
  }>(),
  { title: 'Размещение акции', updatedAtMs: undefined }
)

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const tab = ref<'link' | 'qr' | 'tilda'>('link')
const placement = ref('tilda_banner')
const placements = [
  { value: 'tilda_banner', label: CAMPAIGN_PLACEMENTS.tilda_banner },
  ...LINK_CHANNELS,
  { value: 'untagged', label: 'Без метки' },
  { value: 'custom', label: 'Своя метка' },
]
const linkUtmSource = ref('')
const qrUtmSource = ref('')
const tildaMode = ref<'inline' | 'utm'>('inline')
const copyStatus = ref<'idle' | 'copied' | 'manual'>('idle')
const tagError = computed(() => {
  const value = (
    tab.value === 'qr'
      ? qrUtmSource.value
      : tab.value === 'link' && placement.value === 'custom'
        ? linkUtmSource.value
        : ''
  ).trim()
  return value && !campaignTag.test(value)
    ? 'Укажите название канала без телефона, почты или ссылки.'
    : ''
})
const qrSource = computed(() => qrUtmSource.value.trim() || 'qr_clinic')

let copyResetTimer: number | undefined
onBeforeUnmount(() => window.clearTimeout(copyResetTimer))

// The dialog stays mounted between openings: every opening starts from the defaults.
watch(
  () => props.open,
  (open) => {
    if (!open) return
    tab.value = 'link'
    placement.value = 'tilda_banner'
    linkUtmSource.value = ''
    qrUtmSource.value = ''
    tildaMode.value = 'inline'
  }
)

const shareTabs = [
  { id: 'link', label: 'Ссылка' },
  { id: 'qr', label: CAMPAIGN_PLACEMENTS.qr_clinic, compactLabel: 'QR-код' },
  { id: 'tilda', label: 'Код для Tilda', compactLabel: 'Tilda' },
]

const tildaModeTabs = [
  { id: 'inline', label: 'На странице' },
  { id: 'utm', label: 'UTM-метки' },
]

const previewCover = computed(() =>
  props.isPublished && ['telegram', 'vk', 'max', 'whatsapp'].includes(placement.value)
    ? '/api/public/campaigns/' +
      encodeURIComponent(props.slug) +
      '/og.jpg' +
      (props.updatedAtMs ? '?v=' + props.updatedAtMs : '')
    : ''
)
const failedCover = ref('')
const directUrl = computed(() =>
  buildCampaignPublicUrl({
    publicOrigin: props.publicOrigin,
    slug: props.slug,
    utmSource:
      placement.value === 'untagged'
        ? undefined
        : placement.value === 'custom'
          ? linkUtmSource.value
          : placement.value,
  })
)

const qrUrl = computed(() =>
  buildCampaignPublicUrl({
    publicOrigin: props.publicOrigin,
    slug: props.slug,
    utmSource: qrSource.value,
  })
)

const activeSnippet = computed(() => {
  if (tildaMode.value === 'inline') {
    return buildTildaInlineSnippet({ publicOrigin: props.publicOrigin, slug: props.slug })
  }
  return buildTildaUtmPassthroughSnippet(props.publicOrigin)
})

function qrDownloadHref(format: 'svg' | 'png') {
  return `/api/admin/campaigns/${props.campaignId}/qr.${format}?utm_source=${encodeURIComponent(qrSource.value)}`
}

const copyText = computed(() => {
  if (tagError.value) return ''
  if (tab.value === 'tilda') return activeSnippet.value
  return tab.value === 'qr' ? qrUrl.value : directUrl.value
})

watch([() => props.open, tab, copyText], () => {
  copyStatus.value = 'idle'
})

async function copyValue() {
  const text = copyText.value
  const ok = await copyTextSafely(text)
  if (!props.open || copyText.value !== text) return
  window.clearTimeout(copyResetTimer)
  copyStatus.value = ok ? 'copied' : 'manual'
  if (ok) copyResetTimer = window.setTimeout(() => (copyStatus.value = 'idle'), 2000)
}

// The Tilda mock-up page exists only in development builds (see nuxt.config.ts).
const showTildaMockup = import.meta.dev
</script>

<template>
  <UiDialog
    :open="open"
    :title="title"
    :description="campaignName"
    size="lg"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-4">
      <p class="sr-only" role="status">{{ copyStatus === 'copied' ? 'Скопировано' : '' }}</p>
      <div
        v-if="!isPublished"
        class="rounded-control border border-status-warning-border bg-status-warning-bg px-3.5 py-2.5 text-label text-status-warning"
      >
        Акция пока в черновике. Опубликуйте её, чтобы ссылка и QR-код открывались у гостей.
      </div>

      <UiTabs
        v-model="tab"
        :items="shareTabs"
        variant="segmented"
        size="sm"
        stretch
        wrap
        aria-label="Способ размещения акции"
      />

      <!-- Link or button -->
      <div v-if="tab === 'link'" class="space-y-4">
        <UiSelect v-model="placement" :options="placements" label="Где разместить ссылку" />
        <UiInput
          v-if="placement === 'custom'"
          v-model="linkUtmSource"
          :error="tagError"
          :maxlength="120"
          label="Метка канала"
          optional-label="необязательно"
          placeholder="Например: tilda_banner"
          hint="Позволяет видеть в разделе «Аналитика», откуда пришли гости."
          autocomplete="off"
          :spellcheck="false"
        />
        <div v-if="!tagError">
          <p class="text-label font-medium text-ink-secondary">Ссылка на акцию</p>
          <p
            class="mt-1.5 select-all rounded-control border border-border bg-canvas px-3 py-2.5 font-mono text-label break-all text-ink"
          >
            {{ directUrl }}
          </p>

          <!-- Phones: two full-width rows; from 640px side by side at their own width. -->
          <div class="mt-3 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <UiButton variant="primary" @click="copyValue">
              <Check v-if="copyStatus === 'copied'" aria-hidden="true" class="size-4" />
              <Copy v-else aria-hidden="true" class="size-4" />
              <span>{{ copyStatus === 'copied' ? 'Скопировано' : 'Копировать ссылку' }}</span>
            </UiButton>

            <UiButton
              v-if="isPublished"
              variant="secondary"
              :href="directUrl"
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink aria-hidden="true" class="size-4" />
              <span>Открыть</span>
            </UiButton>
          </div>
        </div>

        <figure
          v-if="previewCover"
          class="grid gap-3 border-t border-border pt-4 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] sm:items-center"
        >
          <p
            v-if="failedCover === previewCover"
            class="text-label text-ink-secondary"
            role="status"
          >
            Обложка не загрузилась. Ссылку можно скопировать.
          </p>
          <img
            v-else
            :key="previewCover"
            :src="previewCover"
            class="aspect-[1200/630] w-full rounded-control border border-border"
            alt="Обложка опубликованной акции"
            width="1200"
            height="630"
            @error="failedCover = previewCover"
          />
          <figcaption class="space-y-2">
            <p class="text-label font-medium text-ink">Обложка ссылки</p>
            <p class="text-label text-pretty text-ink-secondary">
              Из опубликованной версии. В мессенджере прежняя картинка может сохраняться некоторое
              время.
            </p>
            <UiButton
              v-if="failedCover !== previewCover"
              variant="ghost"
              :href="previewCover.replace('/og.jpg', '/og.png')"
              download="ReMe-cover.png"
              ><Download aria-hidden="true" class="size-4" />Скачать обложку</UiButton
            >
          </figcaption>
        </figure>
        <div
          v-if="placement === 'tilda_banner'"
          class="border-t border-border pt-4 text-label leading-relaxed"
        >
          Вставьте ссылку в настройки кнопки или баннера в Tilda и опубликуйте страницу. При смене
          подарков ссылка останется прежней.
        </div>
      </div>

      <!-- Printable QR code -->
      <div v-else-if="tab === 'qr'" class="space-y-4">
        <UiInput
          v-model="qrUtmSource"
          :error="tagError"
          :maxlength="64"
          label="Метка канала"
          optional-label="по умолчанию qr_clinic"
          placeholder="qr_clinic"
          hint="Метка сохраняется при выдаче подарка."
          autocomplete="off"
          :spellcheck="false"
        />

        <div v-if="!tagError" class="flex flex-col items-center">
          <div class="size-44 rounded-control border border-border bg-surface p-2">
            <QrCodeSvg :seed="qrUrl" fg-color="#1F1D1A" />
          </div>
          <p
            class="mt-3 select-all break-all text-center font-mono text-caption text-ink-secondary"
          >
            {{ qrUrl }}
          </p>
        </div>

        <div v-if="!tagError" class="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <UiButton variant="primary" @click="copyValue">
            <QrCode aria-hidden="true" class="size-4" />
            <span>{{ copyStatus === 'copied' ? 'Скопировано' : 'Копировать ссылку' }}</span>
          </UiButton>
          <UiButton variant="secondary" :href="qrDownloadHref('png')" external>
            <Download aria-hidden="true" class="size-4" />
            <span>Скачать PNG</span>
          </UiButton>
          <UiButton variant="secondary" :href="qrDownloadHref('svg')" external>
            <Download aria-hidden="true" class="size-4" />
            <span>Скачать SVG</span>
          </UiButton>
        </div>
      </div>

      <!-- Tilda integration -->
      <div v-else class="space-y-3.5">
        <UiTabs
          v-model="tildaMode"
          :items="tildaModeTabs"
          variant="segmented"
          size="sm"
          stretch
          aria-label="Режим кода для Tilda"
        />

        <p class="text-caption leading-relaxed text-ink-secondary">
          <template v-if="tildaMode === 'inline'">
            Добавьте блок <strong>«T123 HTML-код»</strong> в том месте страницы Tilda, где должна
            отображаться акция. Высота подстраивается автоматически.
          </template>
          <template v-else>
            Необязательный скрипт для подвала Tilda: автоматически переносит рекламные метки (<code
              class="font-mono text-ink"
              >utm_*</code
            >, <code class="font-mono text-ink">yclid</code>) со страницы клиники на прямые кнопки
            акции.
          </template>
        </p>

        <pre
          tabindex="0"
          aria-label="Код для вставки на сайт"
          class="max-h-48 select-all overflow-auto focus-visible:outline-2 focus-visible:outline-focus rounded-control border border-border bg-canvas p-3 font-mono text-caption text-ink"
          >{{ activeSnippet }}</pre>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <UiButton variant="primary" @click="copyValue">
            <Check v-if="copyStatus === 'copied'" aria-hidden="true" class="size-4" />
            <Code2 v-else aria-hidden="true" class="size-4" />
            <span>{{ copyStatus === 'copied' ? 'Скопировано' : 'Копировать код для T123' }}</span>
          </UiButton>

          <NuxtLink
            v-if="showTildaMockup"
            :to="`/admin/tilda-playground?slug=${encodeURIComponent(slug)}`"
            external
            class="inline-flex min-h-11 items-center gap-1.5 rounded-control text-label font-medium text-accent dense:min-h-9 hover:underline"
            @click="emit('update:open', false)"
          >
            <span>Проверить на макете страницы Tilda</span>
            <ArrowRight aria-hidden="true" class="size-4" />
          </NuxtLink>
        </div>
      </div>
      <p v-if="copyStatus === 'manual'" role="alert" class="text-label text-status-warning">
        Не удалось скопировать. Выделите {{ tab === 'tilda' ? 'код' : 'ссылку' }} и скопируйте
        вручную.
      </p>
    </div>
  </UiDialog>
</template>
