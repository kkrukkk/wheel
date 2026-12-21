<script setup lang="ts">
import CampaignPage from '~/components/campaign/CampaignPage.vue'
import type { SpinSubmitPayload, SpinSubmitResult } from '~/composables/useCampaignDraw'
import CampaignNotice from '~/components/campaign/CampaignNotice.vue'
import { useConsentPixels } from '~/composables/useConsentPixels'
import type { CampaignViewModel, PresetId } from '~~/shared/constants/presets'
import { formatCampaignCountdownMsk } from '~~/shared/domain/msk'
import type { EntitlementViewDTO, PublicCampaignDTO, PublicEvent } from '~~/shared/schemas/public'
import { isCompactCampaignWidth } from '~/utils/campaignLayout'

definePageMeta({
  layout: false,
  key: (route) => route.path,
  middleware: (to) => {
    const raw = String(to.params.slug || '')
    const canonical = raw.trim().toLowerCase()
    if (canonical && raw !== canonical) {
      return navigateTo(
        { path: '/c/' + encodeURIComponent(canonical), query: to.query, hash: to.hash },
        { redirectCode: 302, replace: true }
      )
    }
  },
})

const route = useRoute()
const slug = computed(() =>
  String(route.params.slug || '')
    .trim()
    .toLowerCase()
)
const isEmbed = computed(() => route.query.embed === '1')
const setupStartedAt = import.meta.client ? performance.now() : 0
const ssrEvent = useRequestEvent()

const {
  data: publicDto,
  error: loadError,
  status: loadStatus,
  refresh,
} = await useFetch<PublicCampaignDTO>(() => `/api/public/campaigns/${slug.value}`, {
  key: () => `public-campaign-${slug.value}`,
  onResponse({ response }) {
    // An internal SSR fetch does not automatically forward the assignment to the browser.
    if (import.meta.server && ssrEvent) {
      for (const cookie of response.headers.getSetCookie()) {
        if (cookie.startsWith('reme_layout_')) ssrEvent.node.res.appendHeader('Set-Cookie', cookie)
      }
    }
  },
})

if (loadError.value?.statusCode === 404) {
  throw createError({
    statusCode: 404,
    statusMessage: 'Not Found',
    message: 'Акция не найдена',
    fatal: import.meta.client,
  })
}

const config = useRuntimeConfig()

const ogOrigin = computed(() => String(config.public.appOrigin).replace(/\/$/, ''))
const ogTitle = computed(
  () => publicDto.value?.appearance.metaTitle || 'Колесо фортуны — Re’Me Clinic'
)
const ogDescription = computed(
  () =>
    publicDto.value?.appearance.metaDescription ||
    'Получите подарочный сертификат клиники эстетической медицины Re’Me Clinic.'
)
const ogImageUrl = computed(() => {
  const version = publicDto.value?.updatedAtMs ? `?v=${publicDto.value.updatedAtMs}` : ''
  return `${ogOrigin.value}/api/public/campaigns/${slug.value}/og.jpg${version}`
})

useSeoMeta({
  title: ogTitle,
  description: ogDescription,
  ogSiteName: 'Re’Me Clinic',
  ogLocale: 'ru_RU',
  ogTitle,
  ogDescription,
  ogType: 'website',
  ogUrl: () => `${ogOrigin.value}/c/${slug.value}`,
  ogImage: ogImageUrl,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageType: 'image/jpeg',
  ogImageAlt: ogTitle,
  twitterCard: 'summary_large_image',
  twitterTitle: ogTitle,
  twitterDescription: ogDescription,
  twitterImage: ogImageUrl,
})

// Mirror campaign preset onto <html> so embedded pages never expose a mismatched canvas band.
// UTM and embed variants of one campaign point search engines at the one clean URL.
useHead({
  link: [{ rel: 'canonical', href: () => `${ogOrigin.value}/c/${slug.value}` }],
  meta: [
    {
      name: 'viewport',
      content: 'width=device-width, initial-scale=1, viewport-fit=cover',
    },
  ],
  htmlAttrs: {
    'data-surface': 'campaign',
    'data-preset': () => publicDto.value?.themePreset || 'brandbook-olive',
  },
})

const viewModel = computed<CampaignViewModel | null>(() => {
  const dto = publicDto.value
  if (!dto) return null
  return {
    id: dto.id,
    revision: dto.revision,
    slug: dto.slug,
    name: dto.name,
    status: dto.status,
    startsAtLabel: dto.startsAtLabel,
    countdownLabel:
      countdownNow.value === null
        ? dto.countdownLabel
        : formatCampaignCountdownMsk(dto.endsAtMs, countdownNow.value),
    expiresDisplay: dto.expiresDisplay,
    showCountdown: dto.showCountdown,
    exhaustedMode: dto.exhaustedSectorMode,
    presetId: dto.themePreset as PresetId,
    mechanic: dto.appearance.mechanic,
    rimStyle: dto.appearance.rimStyle,
    textMode: dto.appearance.textMode,
    ...dto.legal,
    giftMethod: dto.appearance.giftMethod,
    availableBots: dto.appearance.availableBots,
    botPhoneRequired: dto.appearance.botPhoneRequired,
    allowRespin: dto.appearance.allowRespin,
    pageLayout: dto.appearance.pageLayout,
    headline: dto.appearance.headline,
    ctaLabel: dto.appearance.ctaLabel,
    resultHeadline: dto.result.resultHeadline,
    resultDescription: dto.result.resultDescription,
    sqnsBookingUrl: dto.result.sqnsBookingUrl,
    showLogo: dto.appearance.showLogo,
    backgroundImagePath: dto.appearance.backgroundImagePath,
    backgroundOverlay: dto.appearance.backgroundOverlay,
    logoImagePath: dto.appearance.logoImagePath,
    customEndedHeadline: dto.result.customEndedHeadline,
    customEndedDescription: dto.result.customEndedDescription,
    sectors: dto.sectors,
    formFields: dto.formFields,
  }
})

const campaignContent = useTemplateRef<HTMLElement>('campaignContent')
const { cookiesReady, cookiesBlocked, storageBlocked } = useCampaignFrame(isEmbed, campaignContent)
const {
  screenState,
  recoveredEntitlement,
  hasRecoveryHint,
  recoveryFailed,
  recoveryNotice,
  checkingRecovery,
  countdownNow,
  requestRecovery,
  leaveRecovery,
  recheckCampaign,
  beginSubmission,
  finishSubmission,
  applyRecoveredEntitlement,
} = useCampaignRecovery(slug.value, publicDto, refresh, cookiesBlocked)

const pixels = useConsentPixels({
  yandexMetricaId: () => publicDto.value?.analytics.yandexMetricaId || '',
  vkPixelId: () => publicDto.value?.analytics.vkPixelId || '',
})

// A gift from a chat may have no number behind it, so do not send that guest to the desk with one.
const byPhoneOnly = computed(() => (publicDto.value?.appearance.giftMethod ?? 'phone') === 'phone')
const { attempt, journey, giftLink, submitSpin, detectDeviceType, standalonePath } =
  useParticipation(slug.value, publicDto, hasRecoveryHint)

function sendPublicEvent(eventType: PublicEvent, readyMs?: number, errorKind?: string) {
  $fetch(`/api/public/campaigns/${slug.value}/events`, {
    method: 'POST',
    body: {
      eventType,
      ...journey.identifiers(),
      revision: publicDto.value?.revision,
      errorKind,
      deviceType: detectDeviceType(),
      compact:
        eventType === 'wheel_open' && publicDto.value?.appearance.compareLayouts
          ? isCompactCampaignWidth(campaignContent.value?.clientWidth || window.innerWidth)
          : undefined,
      ...(readyMs !== undefined ? { readyMs } : {}),
    },
  }).catch(() => {
    // Analytics failure never interrupts UX
  })
  pixels.trackGoal(eventType)
}

const holdRequired = computed(
  () =>
    viewModel.value?.pageLayout === 'spin_first' ||
    viewModel.value?.allowRespin ||
    publicDto.value?.appearance.compareLayouts
)
onMounted(() => {
  let openedRevision: number | undefined
  let initialLoad = true
  watch(
    [publicDto, screenState],
    ([campaign, state]) => {
      if (!campaign) return
      if (initialLoad) {
        initialLoad = false
        pixels.hydrateConsent()
        if (!cookiesBlocked.value || hasRecoveryHint.value) requestRecovery()
      }
      if (
        state !== 'wheel' ||
        campaign.publicState !== 'wheel' ||
        openedRevision === campaign.revision ||
        (cookiesBlocked.value && holdRequired.value)
      )
        return
      openedRevision = campaign.revision
      const readyMs = Math.min(60_000, Math.round(performance.now() - setupStartedAt))
      sendPublicEvent('wheel_open', readyMs)
    },
    { immediate: true, flush: 'post' }
  )
})

async function handleSubmitSpin(payload: SpinSubmitPayload): Promise<SpinSubmitResult> {
  beginSubmission()
  const result = await submitSpin(payload)
  await finishSubmission(result)
  if (result.ok && !result.replayed) pixels.trackGoal('wheel_lead_submit')
  return result
}

function handleSpinComplete(payload: { entitlement?: EntitlementViewDTO }) {
  if (payload.entitlement) applyRecoveredEntitlement(payload.entitlement)
}
watch(
  () => recoveredEntitlement.value?.id,
  (id) => {
    if (!id) return
    // Only the first display in this tab is a conversion, even when the page reloads.
    try {
      const key = 'reme_shown_' + slug.value
      if (sessionStorage.getItem(key) === id) return
      sessionStorage.setItem(key, id)
    } catch {
      // Private browsing may deny storage. Server-side steps are still deduplicated.
    }
    sendPublicEvent('certificate_shown')
  },
  { flush: 'post' }
)
</script>

<template>
  <div ref="campaignContent" class="@container/campaign-host flow-root">
    <CampaignNotice
      v-if="recoveryFailed && !recoveredEntitlement"
      :campaign="viewModel"
      :preset-id="publicDto?.themePreset"
      :embedded="isEmbed"
      title="Не удалось загрузить сертификат"
      :description="
        byPhoneOnly
          ? 'Сертификат сохранён за вашим номером. Проверьте подключение и повторите.'
          : 'Сертификат сохранён. Проверьте подключение и повторите.'
      "
    >
      <template #action>
        <button
          type="button"
          class="campaign-cta w-full sm:w-auto"
          :aria-disabled="checkingRecovery || undefined"
          :aria-busy="checkingRecovery || undefined"
          @click="!checkingRecovery && requestRecovery()"
        >
          {{ checkingRecovery ? 'Загружаем сертификат…' : 'Повторить' }}
        </button>
        <button
          type="button"
          class="campaign-text-link"
          :disabled="checkingRecovery"
          @click="leaveRecovery"
        >
          К акции
        </button>
      </template>
    </CampaignNotice>
    <CampaignNotice
      v-else-if="recoveryNotice"
      :campaign="viewModel"
      :preset-id="publicDto?.themePreset"
      :embedded="isEmbed"
      :title="
        recoveryNotice === 'expired'
          ? 'Срок действия сертификата истёк'
          : recoveryNotice === 'revoked'
            ? 'Доступ к сертификату отозван'
            : 'Срок сохранённого доступа истёк'
      "
      :description="
        byPhoneOnly
          ? 'По вопросам о сертификате обратитесь к администратору клиники: назовите номер телефона, на который он выдан.'
          : 'По вопросам о сертификате обратитесь к администратору клиники: назовите промокод из чата или номер телефона, на который он выдан.'
      "
    >
      <template #action>
        <button type="button" class="campaign-cta w-full sm:w-auto" @click="recoveryNotice = null">
          Вернуться к акции
        </button>
      </template>
    </CampaignNotice>
    <CampaignNotice
      v-else-if="cookiesBlocked && holdRequired && screenState === 'wheel'"
      :embedded="isEmbed"
      :campaign="viewModel"
      :preset-id="publicDto?.themePreset"
      :title="
        publicDto?.appearance.compareLayouts ? 'Для участия нужны cookie' : 'Для брони нужны cookie'
      "
      description="Откройте акцию в браузере с разрешёнными cookie. Подарок ещё не разыгран."
    >
      <template #action>
        <a
          v-if="isEmbed"
          :href="standalonePath"
          class="campaign-cta"
          target="_blank"
          rel="noopener noreferrer"
          >Открыть акцию отдельно</a
        >
        <button v-else type="button" class="campaign-cta" @click="reloadNuxtApp({ force: true })">
          Проверить снова
        </button>
      </template>
    </CampaignNotice>
    <template v-else-if="viewModel">
      <p
        v-if="recoveryFailed"
        class="campaign-banner border-b border-border bg-surface p-3 text-center text-label text-pretty text-ink"
        role="status"
      >
        Не удалось обновить статус сертификата.
        <button
          type="button"
          class="min-h-11 underline"
          :disabled="checkingRecovery"
          @click="requestRecovery()"
        >
          Повторить
        </button>
      </p>
      <p
        v-if="screenState === 'wheel' && (cookiesBlocked || (isEmbed && storageBlocked))"
        class="campaign-banner border-b border-border bg-surface p-3 text-center text-label text-pretty text-ink"
      >
        Сохраните код после выдачи. Браузер может не восстановить результат.
        <a
          v-if="isEmbed"
          :href="standalonePath"
          class="inline-flex min-h-11 items-center underline"
          target="_blank"
          rel="noopener noreferrer"
          >Открыть акцию отдельно</a
        >
      </p>
      <CampaignPage
        :campaign="viewModel"
        mode="standalone"
        :embedded="isEmbed"
        :screen-state="screenState"
        :loading-variant="hasRecoveryHint ? 'result' : 'wheel'"
        :cookies-blocked="cookiesBlocked"
        :entitlement="recoveredEntitlement"
        :on-submit-spin="handleSubmitSpin"
        :attempt="cookiesReady && !cookiesBlocked ? attempt : undefined"
        :gift-link="giftLink"
        :check-result="requestRecovery"
        @metric="(event, kind) => sendPublicEvent(event, undefined, kind)"
        @offer-changed="recheckCampaign"
        @spin-start="sendPublicEvent('wheel_spin')"
        @spin-complete="handleSpinComplete"
        @state-change="(st) => (screenState = st)"
        @sqns-click="sendPublicEvent('sqns_booking_click')"
      />
    </template>
    <CampaignNotice
      v-else-if="loadError"
      :embedded="isEmbed"
      title="Не удалось загрузить акцию"
      description="Проверьте соединение и попробуйте ещё раз."
    >
      <template #action>
        <button
          type="button"
          class="campaign-cta w-full sm:w-auto"
          :aria-disabled="loadStatus === 'pending' || undefined"
          :aria-busy="loadStatus === 'pending' || undefined"
          @click="loadStatus !== 'pending' && refresh()"
        >
          {{ loadStatus === 'pending' ? 'Загружаем…' : 'Повторить загрузку' }}
        </button>
      </template>
    </CampaignNotice>
    <!-- Nuxt keeps the previous page while the campaign loads; this canvas is a last resort. -->
    <div
      v-else
      data-surface="campaign"
      class="min-h-dvh bg-[var(--cmp-canvas)]"
      aria-busy="true"
      role="status"
    >
      <span class="sr-only">Загрузка акции</span>
    </div>
  </div>
</template>
