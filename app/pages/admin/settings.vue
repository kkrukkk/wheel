<script setup lang="ts">
import UiDisclosureToggle from '~/components/ui/UiDisclosureToggle.vue'
import { ArrowRight, ArrowUpRight, ChevronDown, Send } from '@lucide/vue'
import AdminShell from '~/components/admin/AdminShell.vue'
import UiBadge from '~/components/ui/UiBadge.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiEmptyState from '~/components/ui/UiEmptyState.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSwitch from '~/components/ui/UiSwitch.vue'
import { settingsTabs } from '~/utils/settingsTabs'
import UiTabs from '~/components/ui/UiTabs.vue'
import UiTextarea from '~/components/ui/UiTextarea.vue'
import { extractApiErrorMessage, useStaffAuth } from '~/composables/useStaffAuth'
import { useToast } from '~/composables/useToast'
import StaffSettings from '~/components/admin/settings/StaffSettings.vue'
import AuditLog from '~/components/admin/settings/AuditLog.vue'
import PrivacySettings from '~/components/admin/settings/PrivacySettings.vue'
import { REVIEW_PLATFORMS, type ReviewLinks } from '~~/shared/domain/after-visit'
import { formatLeadWonTelegramText, normalizeTelegramChatIds } from '~~/shared/domain/telegram'
import { updateClinicSettingsSchema } from '~~/shared/schemas/admin'

interface ClinicSettingsDTO {
  revision: number
  telegramEnabled: boolean
  telegramChatIds: string[]

  telegramBotConfigured: boolean
  lastTelegramTestAtMsk: string | null
  lastTelegramTestStatus: string
  yandexMetricaId: string
  vkPixelId: string
  defaultSqnsBookingUrl: string
  clinicIpAllowlist: string
  dataRetentionDays: number
  reviewLinks: ReviewLinks
}

definePageMeta({
  layout: false,
  middleware: ['staff-auth'],
})

useSeoMeta({
  title: 'Настройки клиники — Re’Me Clinic',
})

const toast = useToast()
const { adminOrigin, publicOrigin } = useStaffAuth()
const activeTab = ref<'integrations' | 'staff' | 'audit' | 'privacy'>('integrations')
const securityAdvancedOpen = ref(false)
const chatSettingsOpen = ref(false)

// 1. Clinic Settings
const {
  data: settingsRes,
  status: settingsStatus,
  refresh: refreshSettings,
} = await useFetch<{
  settings: ClinicSettingsDTO
  guestBots?: Array<{
    channel: 'telegram' | 'max'
    address: string | null
    lastSentAtMsk: string | null
    liveCampaigns: number
  }>
}>('/api/admin/settings', {
  ...useStaffFetchOptions(),
})

const form = reactive({
  telegramEnabled: false,
  chatIdsText: '',

  yandexMetricaId: '',
  vkPixelId: '',
  defaultSqnsBookingUrl: '',
  clinicIpAllowlist: '',
  reviewLinks: { yandex: '', twoGis: '', prodoctorov: '' },
})
const retentionDays = ref(365)
const revision = ref(0)
const savedChatIds = ref<string[]>([])
const savedTelegramEnabled = ref(false)
const chatIds = computed(() => normalizeTelegramChatIds(form.chatIdsText.split(/[\n,;]+/)))
const telegramChanged = computed(
  () =>
    form.telegramEnabled !== savedTelegramEnabled.value ||
    chatIds.value.join('\n') !== savedChatIds.value.join('\n')
)

const savingSettings = ref(false)
const testingTelegram = ref(false)
const telegramTestOutput = ref<string | null>(null)
const testUnavailable = computed(() => {
  if (!settingsRes.value?.settings.telegramBotConfigured) return 'Бот ещё не подключён на сервере.'
  if (telegramChanged.value) return 'Сначала сохраните изменения Telegram.'
  if (!chatIds.value.length) return 'Добавьте рабочий чат и сохраните настройки.'
  return ''
})

watch(telegramChanged, () => {
  telegramTestOutput.value = null
})

watch(
  () => settingsRes.value?.settings,
  (s) => {
    if (!s) return
    revision.value = s.revision
    savedChatIds.value = s.telegramChatIds
    savedTelegramEnabled.value = s.telegramEnabled
    form.telegramEnabled = s.telegramEnabled
    form.chatIdsText = s.telegramChatIds.join('\n')

    form.yandexMetricaId = s.yandexMetricaId
    form.vkPixelId = s.vkPixelId
    form.defaultSqnsBookingUrl = s.defaultSqnsBookingUrl
    form.clinicIpAllowlist = s.clinicIpAllowlist
    Object.assign(form.reviewLinks, s.reviewLinks)
    retentionDays.value = s.dataRetentionDays
  },
  { immediate: true }
)

const telegramPreviewText = computed(() =>
  formatLeadWonTelegramText({
    campaignName: 'BELLARTI «Белая коза»',
    prizeTitle: 'на биоревитализацию',
    shortLabel: '5 000 ₽',
    issuedAtMs: Date.UTC(2026, 11, 15, 12, 30),
    leadOpaqueId: 'ld_a92c…',
    appOrigin: adminOrigin.value,
  })
)

async function saveSettings() {
  if (savingSettings.value || testingTelegram.value || !settingsRes.value) return
  savingSettings.value = true
  try {
    const input = updateClinicSettingsSchema.safeParse({
      revision: revision.value,
      telegramEnabled: form.telegramEnabled,
      telegramChatIds: chatIds.value,

      yandexMetricaId: form.yandexMetricaId.trim(),
      vkPixelId: form.vkPixelId.trim(),
      defaultSqnsBookingUrl: form.defaultSqnsBookingUrl.trim(),
      clinicIpAllowlist: form.clinicIpAllowlist.trim(),
      reviewLinks: form.reviewLinks,
    })
    if (!input.success) {
      const field = input.error.issues[0]?.path[0]
      if (field === 'clinicIpAllowlist') securityAdvancedOpen.value = true
      if (field === 'telegramChatIds') chatSettingsOpen.value = true
      toast.error('Проверьте настройки', input.error.issues[0]?.message)
      return
    }
    const sent = JSON.stringify(form)
    const result = await $fetch<{ revision: number }>('/api/admin/settings', {
      method: 'PATCH',
      body: input.data,
    })
    revision.value = result.revision
    const saved = input.data.telegramChatIds ?? []
    if (saved.join('\n') !== savedChatIds.value.join('\n')) {
      settingsRes.value.settings.lastTelegramTestAtMsk = null
      settingsRes.value.settings.lastTelegramTestStatus = 'NONE'
      telegramTestOutput.value = null
    }
    savedChatIds.value = saved
    savedTelegramEnabled.value = !!input.data.telegramEnabled
    if (sent === JSON.stringify(form)) {
      form.chatIdsText = saved.join('\n')
      toast.success('Настройки сохранены')
    } else
      toast.info(
        'Есть несохранённые изменения',
        'Сохраните правки, которые внесли во время отправки.'
      )
  } catch (err) {
    toast.error('Не удалось сохранить настройки', extractApiErrorMessage(err))
  } finally {
    savingSettings.value = false
  }
}

async function runTelegramTest() {
  if (testingTelegram.value || savingSettings.value || testUnavailable.value) return
  testingTelegram.value = true
  telegramTestOutput.value = null
  try {
    const res = await $fetch<{
      ok: boolean
      status: string
      testedAtMsk: string
      results: Array<{ chatId: string; ok: boolean; error: string | null }>
    }>('/api/admin/settings/telegram-test', {
      method: 'POST',
      body: { revision: revision.value },
    })
    if (telegramChanged.value) return
    if (res.ok) {
      telegramTestOutput.value = `Доставлено (${res.testedAtMsk})`
      toast.success('Тестовое сообщение отправлено в Telegram')
    } else {
      const firstErr = res.results.find((r) => !r.ok)?.error || 'Ошибка доставки'
      telegramTestOutput.value = `Ошибка доставки (${res.testedAtMsk}): ${firstErr}`
      toast.error('Проверка Telegram завершилась с ошибкой', firstErr)
    }
  } catch (err) {
    const msg = extractApiErrorMessage(err)
    telegramTestOutput.value = msg
    toast.error('Проверка не выполнена', msg)
  } finally {
    testingTelegram.value = false
  }
}

// The Tilda mock-up page exists only in development builds (see nuxt.config.ts).
const showTildaMockup = import.meta.dev
</script>

<template>
  <AdminShell active-section="settings" page-title="Настройки клиники">
    <UiTabs
      v-model="activeTab"
      :items="settingsTabs"
      variant="underline"
      wrap
      aria-label="Разделы настроек"
    />

    <UiEmptyState
      v-if="!settingsRes && (activeTab === 'integrations' || activeTab === 'privacy')"
      class="mt-6"
      tone="danger"
      title="Не удалось загрузить настройки клиники"
      description="Проверьте соединение и повторите попытку."
      role="alert"
    >
      <UiButton
        variant="secondary"
        :loading="settingsStatus === 'pending'"
        @click="refreshSettings()"
      >
        Повторить загрузку
      </UiButton>
    </UiEmptyState>
    <!-- TAB 1: TELEGRAM, ANALYTICS & TILDA -->
    <section
      v-else-if="activeTab === 'integrations'"
      class="mt-4 grid grid-cols-1 items-start gap-4 lg:mt-5 lg:grid-cols-2 lg:gap-5"
    >
      <div class="min-w-0 space-y-4">
        <section v-if="settingsRes?.guestBots" class="ui-panel" aria-labelledby="guest-bots">
          <h2 id="guest-bots" class="text-body font-semibold text-ink">Боты для гостей</h2>
          <p class="mt-1 text-label text-ink-secondary">
            Гость забирает подарок в одном из подключённых мессенджеров.
          </p>
          <ul class="mt-3 divide-y divide-border">
            <li
              v-for="bot in settingsRes.guestBots"
              :key="bot.channel"
              class="flex items-center justify-between gap-3 py-3 last:pb-0"
            >
              <div class="min-w-0">
                <p class="text-data font-semibold wrap-anywhere text-ink">
                  {{ bot.channel === 'telegram' ? 'Telegram' : 'MAX' }}
                  <span v-if="bot.address" class="block font-normal text-ink-secondary">
                    {{ bot.address }}</span
                  >
                </p>
                <p
                  v-if="!bot.address || bot.lastSentAtMsk"
                  class="text-label text-pretty text-ink-secondary"
                >
                  <template v-if="!bot.address">Подключите бота на сервере.</template>
                  <template v-else>Последний подарок отправлен {{ bot.lastSentAtMsk }}.</template>
                </p>
              </div>
              <span
                class="shrink-0 text-data"
                :class="
                  bot.address
                    ? 'text-status-success'
                    : bot.liveCampaigns
                      ? 'text-status-danger'
                      : 'text-ink-secondary'
                "
              >
                {{ bot.address ? 'Подключён' : 'Не подключён' }}
              </span>
            </li>
          </ul>
        </section>
        <div class="ui-panel">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-body font-semibold text-ink">Запись и счётчики</h2>
              <p class="mt-1 text-label text-ink-secondary">
                Счётчики включаются после согласия гостя на cookie.
              </p>
            </div>
            <NuxtLink
              v-if="showTildaMockup"
              to="/admin/tilda-playground"
              external
              class="inline-flex min-h-11 items-center gap-1 rounded-control text-label font-medium text-accent dense:min-h-9 hover:underline"
            >
              <span>Проверка интеграции с Tilda</span>
              <ArrowRight aria-hidden="true" class="size-4" />
            </NuxtLink>
          </div>

          <div class="mt-4 space-y-3">
            <UiInput
              v-model="form.defaultSqnsBookingUrl"
              type="url"
              inputmode="url"
              autocomplete="off"
              :spellcheck="false"
              label="Основная ссылка онлайн-записи SQNS"
              placeholder="https://app3.sqns.ru/booking/…"
            />

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <UiInput
                v-model="form.yandexMetricaId"
                inputmode="numeric"
                autocomplete="off"
                :spellcheck="false"
                label="Номер счётчика Яндекс.Метрики"
                placeholder="Только цифры"
              />
              <UiInput
                v-model="form.vkPixelId"
                inputmode="numeric"
                autocomplete="off"
                :spellcheck="false"
                label="ID пикселя VK Рекламы"
                placeholder="Только цифры"
              />
            </div>

            <div class="border-t border-border pt-3">
              <UiDisclosureToggle
                v-model:open="securityAdvancedOpen"
                label="Ограничение входа по IP"
                controls="security-advanced-panel"
              />

              <div v-if="securityAdvancedOpen" id="security-advanced-panel" class="mt-2">
                <UiTextarea
                  v-model="form.clinicIpAllowlist"
                  label="Разрешённые IP-адреса для входа сотрудников"
                  optional-label="необязательно"
                  placeholder="Оставьте пустым для входа из любой сети"
                  :rows="2"
                  :spellcheck="false"
                  hint="Указывайте только если у клиники фиксированный внешний IP-адрес."
                />
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="min-w-0 space-y-4">
        <div class="ui-panel">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 class="text-body font-semibold text-ink">Чат клиники в Telegram</h2>
            </div>
            <!-- Without a token the callout below says it once; the badge only confirms success. -->
            <UiBadge
              v-if="settingsRes?.settings.telegramBotConfigured"
              tone="success"
              dot
              size="sm"
            >
              Бот подключён
            </UiBadge>
          </div>
          <p
            v-if="settingsRes && !settingsRes.settings.telegramBotConfigured"
            class="mt-3 rounded-control border border-status-warning-border bg-status-warning-bg px-3 py-2 text-label text-status-warning"
          >
            Бот для сотрудников не подключён. Проверить отправку можно после подключения бота на
            сервере.
          </p>

          <div class="mt-3 space-y-1">
            <UiSwitch
              v-model="form.telegramEnabled"
              :disabled="!settingsRes?.settings.telegramBotConfigured && !form.telegramEnabled"
              label="Отправлять уведомления о новых сертификатах"
            />

            <UiDisclosureToggle
              v-model:open="chatSettingsOpen"
              label="Параметры чата"
              controls="clinic-chat-ids"
            />
            <UiTextarea
              v-if="chatSettingsOpen"
              id="clinic-chat-ids"
              v-model="form.chatIdsText"
              class="pb-3"
              label="ID рабочих чатов"
              placeholder="-1001234567890"
              :rows="2"
              :spellcheck="false"
              hint="До 10 чатов, каждый ID с новой строки."
            />

            <details class="group">
              <summary class="ui-disclosure">
                Пример сообщения в Telegram<ChevronDown
                  class="size-4 shrink-0 transition-transform duration-[var(--duration-fast)] group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <pre
                class="mt-2 whitespace-pre-wrap wrap-anywhere rounded-control bg-surface-subtle p-3 font-sans text-label"
                >{{ telegramPreviewText }}</pre>
              <p class="mt-2 text-label text-ink-secondary">
                Контакты и промокод доступны только в кабинете.
              </p>
            </details>

            <div class="flex flex-wrap items-center gap-x-3 gap-y-2 pt-1">
              <UiButton
                variant="secondary"
                block
                :loading="testingTelegram"
                :disabled="savingSettings || !!testUnavailable"
                @click="runTelegramTest"
              >
                <Send aria-hidden="true" class="size-4" />
                <span>Проверить отправку</span>
              </UiButton>
              <p
                v-if="settingsRes?.settings.telegramBotConfigured"
                class="text-label text-ink-secondary"
              >
                {{ testUnavailable || 'Проверка отправит сообщение в сохранённые чаты.' }}
              </p>
            </div>

            <div
              v-if="
                !telegramChanged &&
                (telegramTestOutput || settingsRes?.settings.lastTelegramTestAtMsk)
              "
              class="rounded-control bg-surface-subtle px-3 py-2 text-caption text-ink-secondary"
            >
              <p v-if="telegramTestOutput" class="font-medium text-ink">{{ telegramTestOutput }}</p>
              <p v-else-if="settingsRes?.settings.lastTelegramTestAtMsk" class="tabular-nums">
                Последняя проверка: {{ settingsRes.settings.lastTelegramTestAtMsk }} ({{
                  settingsRes.settings.lastTelegramTestStatus === 'OK' ? 'успешно' : 'ошибка'
                }})
              </p>
            </div>
          </div>
        </div>
        <div class="ui-panel">
          <div class="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 class="text-body font-semibold text-ink">Отзывы после визита</h2>
            <a
              :href="publicOrigin + '/spasibo'"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex min-h-11 items-center gap-1 rounded-control text-label font-medium text-accent dense:min-h-0 hover:underline"
            >
              Страница для гостя
              <ArrowUpRight aria-hidden="true" class="size-4" />
            </a>
          </div>
          <p class="mt-1 text-label text-pretty text-ink-secondary">
            Ссылки увидят все гости после погашения подарка. Скидка или бонус за отзыв нарушает
            правила этих площадок.
          </p>
          <div class="mt-4 space-y-3">
            <UiInput
              v-for="place in REVIEW_PLATFORMS"
              :key="place.key"
              v-model="form.reviewLinks[place.key]"
              type="url"
              inputmode="url"
              autocomplete="off"
              :spellcheck="false"
              :label="place.label"
              :placeholder="place.example"
            />
          </div>
        </div>
      </div>
      <!-- Saves both columns, so it sits under both, not inside the chat panel's column. -->
      <div class="flex justify-end lg:col-span-2">
        <UiButton
          class="max-sm:w-full"
          variant="primary"
          :loading="savingSettings"
          :disabled="testingTelegram"
          @click="saveSettings"
        >
          Сохранить настройки
        </UiButton>
      </div>
    </section>

    <StaffSettings v-else-if="activeTab === 'staff'" />
    <AuditLog v-else-if="activeTab === 'audit'" />
    <PrivacySettings v-else v-model="retentionDays" v-model:revision="revision" />
  </AdminShell>
</template>
