<script setup lang="ts">
import type { NuxtError } from 'nuxt/app'
import { ArrowLeft } from '@lucide/vue'
import RemeMark from '~/components/brand/RemeMark.vue'
import CampaignNotice from '~/components/campaign/CampaignNotice.vue'
import UiButton from '~/components/ui/UiButton.vue'
import { typo } from '~~/shared/domain/typography'

const props = defineProps<{
  error: NuxtError
}>()

// Nuxt renders errors through an internal `/__nuxt_error` request, so the request URL on the
// server is not the page the visitor opened. The route keeps the original path on both sides.
const route = useRoute()
// The security middleware resolves the host once; the state carries it to the client unchanged.
// On the split public host a staff path is just a missing page, never a way into the workspace.
const hostSurface = useState<string>(
  'error-host-surface',
  () => useRequestEvent()?.context.hostSurface ?? 'combined'
)
const isAdminSurface = computed(
  () =>
    hostSurface.value === 'admin' ||
    (hostSurface.value !== 'public' && route.path.startsWith('/admin'))
)
const isNotFound = computed(() => props.error?.statusCode === 404)

const heading = computed(() => {
  if (isNotFound.value) {
    return isAdminSurface.value ? 'Страница не найдена' : 'Акция или страница не найдена'
  }
  return 'Сервис временно недоступен'
})

const description = computed(() => {
  if (isNotFound.value) {
    return isAdminSurface.value
      ? 'Проверьте адрес ссылки или вернитесь в рабочий кабинет.'
      : 'Ссылка неверна или акция уже недоступна. Записаться в клинику можно онлайн или по телефону.'
  }
  return 'Не удалось открыть страницу. Попробуйте обновить её через несколько секунд.'
})

useSeoMeta({
  title: () => `${heading.value} — Re’Me Clinic`,
})

function handleBack() {
  clearError({ redirect: isAdminSurface.value ? '/admin' : '/' })
}
</script>

<template>
  <!-- Public errors use the campaign's lifecycle template; staff errors keep the workspace frame. -->
  <CampaignNotice
    v-if="!isAdminSurface"
    :title="heading"
    :description="description"
    :embedded="route.query.embed === '1'"
  />

  <div v-else data-surface="admin" class="flex min-h-dvh flex-col bg-canvas text-ink antialiased">
    <header class="border-b border-border bg-surface">
      <div
        class="mx-auto flex h-15 max-w-frame items-center px-frame-gutter md:px-frame-gutter-wide"
      >
        <RemeMark variant="wordmark" class="h-[20px] w-auto text-ink" />
      </div>
    </header>

    <main
      class="mx-auto flex w-full max-w-frame flex-1 items-center px-frame-gutter py-12 md:px-frame-gutter-wide"
    >
      <div class="max-w-lg space-y-4">
        <h1 class="text-title font-semibold text-balance">
          {{ typo(heading) }}
        </h1>
        <p class="text-body text-pretty text-ink-secondary">
          {{ typo(description) }}
        </p>
        <div class="pt-2">
          <UiButton @click="handleBack">
            <ArrowLeft aria-hidden="true" class="size-4" />
            <span>В кабинет клиники</span>
          </UiButton>
        </div>
      </div>
    </main>
  </div>
</template>
