<script setup lang="ts">
import { AlertTriangle, ArrowLeft, CalendarDays, ChevronDown, RefreshCw } from '@lucide/vue'
import AdminShell from '~/components/admin/AdminShell.vue'
import EraseDataDialog from '~/components/admin/EraseDataDialog.vue'
import UiBadge from '~/components/ui/UiBadge.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiEmptyState from '~/components/ui/UiEmptyState.vue'
import UiSkeleton from '~/components/ui/UiSkeleton.vue'
import { extractApiErrorMessage } from '~/composables/useStaffAuth'
import { useToast } from '~/composables/useToast'
import { formatPrizeHeading } from '~~/shared/constants/presets'
import CertificateTerms from '~/components/admin/CertificateTerms.vue'
import { mediumName, placementName } from '~~/shared/constants/placements'
import {
  formatAuditActionRu,
  formatDeviceTypeRu,
  formatTelegramDeliveryStatusRu,
} from '~~/shared/domain/audit-labels'
import { ARRIVAL_LABEL, formatEntitlementStatusRu } from '~~/shared/domain/entitlement-state'
import { eventDayLabel } from '~~/shared/domain/invite'
import { typo } from '~~/shared/domain/typography'
import type { LeadDetailDTO } from '~~/shared/domain/lead-detail'
import LeadConsentProof from '~/components/admin/leads/LeadConsentProof.vue'
import LeadFollowUp from '~/components/admin/leads/LeadFollowUp.vue'
import LeadCertificateActions from '~/components/admin/leads/LeadCertificateActions.vue'

const returnQueue = useLeadQueueReturn()
onBeforeRouteLeave((to) => {
  if (to.name !== 'admin-leads') returnQueue.value = null
})

definePageMeta({
  layout: false,
  middleware: ['staff-auth'],
})

const route = useRoute()
const opaqueId = computed(() => String(route.params.opaqueId || ''))
const toast = useToast()

const {
  data: res,
  pending: loading,
  error: loadError,
  refresh,
} = await useFetch<{ lead: LeadDetailDTO }>(() => `/api/admin/leads/${opaqueId.value}`, {
  ...useStaffFetchOptions(),
})

const lead = computed(() => (res.value?.lead.opaqueId === opaqueId.value ? res.value.lead : null))
const leadTitle = computed(() => {
  const item = lead.value
  if (!item) return ''
  if (item.customerName) return item.customerName
  return item.canonicalPhone ? 'Гость ·· ' + item.canonicalPhone.slice(-4) : 'Гость без номера'
})

useSeoMeta({ title: 'Заявка — Re’Me Clinic' })

const eraseOpen = ref(false)
const certificateStatus = useTemplateRef('certificateStatus')
const erasedNotice = useTemplateRef('erasedNotice')

// A successful operation may remove the dialog opener while the request is in flight.
async function refreshCertificate() {
  const previous = lead.value?.status
  await refresh()
  await nextTick()
  const active = document.activeElement
  if (active && active !== document.body && !active.closest('[role="dialog"][data-state="closed"]'))
    return
  if (lead.value?.isErased) erasedNotice.value?.focus()
  else if (previous !== lead.value?.status) certificateStatus.value?.focus()
}

const actionBusy = ref(false)
const retryingTg = ref(false)
const chatFailed = computed(() => lead.value?.deliveries.some((d) => d.status === 'FAILED'))

watch(opaqueId, () => {
  eraseOpen.value = false
})

async function handleTelegramRetry() {
  if (!lead.value || retryingTg.value) return
  retryingTg.value = true
  try {
    const out = await $fetch<{
      ok?: boolean
      processed?: number
      sent?: number
      failed?: number
      rescheduled?: number
    }>(`/api/admin/leads/${lead.value.opaqueId}/telegram-retry`, { method: 'POST' })
    if ((out.failed ?? 0) > 0 && (out.sent ?? 0) === 0) {
      toast.error(
        'Не удалось отправить уведомление в Telegram',
        'Проверьте рабочий чат в настройках или обратитесь к администратору сервера.'
      )
    } else if ((out.failed ?? 0) > 0) {
      toast.error(
        'Не все чаты получили уведомление',
        `Отправлено: ${out.sent ?? 0}, ошибок: ${out.failed ?? 0}.`
      )
    } else if ((out.sent ?? 0) > 0) {
      toast.success('Уведомление отправлено в Telegram')
    } else if ((out.rescheduled ?? 0) > 0) {
      toast.info('Отправка поставлена в очередь', 'Повторная попытка выполнится автоматически.')
    } else {
      toast.info('Нет ожидающих уведомлений для отправки')
    }
    await refresh()
  } catch (err) {
    toast.error('Не удалось повторить отправку', extractApiErrorMessage(err))
  } finally {
    retryingTg.value = false
  }
}

async function handleEraseLead() {
  if (!lead.value || actionBusy.value) return
  actionBusy.value = true
  try {
    const { voidedEntitlements } = await $fetch(`/api/admin/leads/${lead.value.opaqueId}/erase`, {
      method: 'POST',
    })
    eraseOpen.value = false
    toast.info(
      'Персональные данные удалены по 152‑ФЗ',
      voidedEntitlements ? 'Сертификат аннулирован.' : undefined
    )
    await refreshCertificate()
  } catch (err) {
    toast.error('Не удалось удалить данные', extractApiErrorMessage(err))
  } finally {
    actionBusy.value = false
  }
}

/** Erasure scrubs free text to a marker; show it in words, not as a technical token. */
function humanReason(reason: string | null | undefined): string {
  return reason === '[ERASED]' ? 'удалена вместе с персональными данными' : reason || ''
}

const claimedBy = {
  phone: 'на сайте, по телефону',
  telegram: 'в боте Telegram',
  max: 'в боте MAX',
} as const
</script>

<template>
  <AdminShell active-section="leads" page-title="Заявка">
    <template #actions>
      <NuxtLink
        to="/admin/leads"
        class="inline-flex min-h-11 items-center gap-1.5 text-data font-medium text-accent dense:min-h-9 hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" class="size-4" />
        <span>Все заявки</span>
      </NuxtLink>
    </template>

    <div v-if="loading && !lead" class="space-y-4">
      <div class="rounded-card border border-border bg-surface p-6">
        <UiSkeleton height-class="h-6" width-class="w-64" />
        <UiSkeleton class="mt-3" height-class="h-4" width-class="w-40" />
      </div>
    </div>

    <UiEmptyState
      v-else-if="loadError && loadError.statusCode !== 404"
      tone="danger"
      title="Не удалось загрузить заявку"
      description="Проверьте соединение и попробуйте ещё раз."
    >
      <UiButton variant="secondary" @click="refresh()">Повторить</UiButton>
    </UiEmptyState>
    <UiEmptyState
      v-else-if="!lead"
      title="Заявка не найдена"
      description="Проверьте ссылку или вернитесь в общий список заявок."
    >
      <UiButton to="/admin/leads">К списку заявок</UiButton>
    </UiEmptyState>

    <div
      v-else
      class="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)] lg:items-start lg:gap-5"
    >
      <a
        v-if="chatFailed"
        href="#clinic-chat"
        class="flex min-h-target items-center gap-2 rounded-control border border-status-danger-border bg-status-danger-bg px-3 py-2 text-label text-status-danger lg:hidden"
      >
        <AlertTriangle aria-hidden="true" class="size-4 shrink-0" />Сбой отправки в чат клиники
        <ChevronDown aria-hidden="true" class="ms-auto size-4 shrink-0" />
      </a>
      <!-- 152-FZ Erased Notice -->
      <div
        v-if="lead.isErased"
        ref="erasedNotice"
        tabindex="-1"
        class="rounded-card border lg:col-span-2 border-status-warning-border bg-status-warning-bg p-4 text-label text-status-warning"
      >
        <p class="font-semibold">Персональные данные удалены по 152‑ФЗ ({{ lead.erasedAtMsk }})</p>
        <p class="mt-1 text-ink">
          Контактные данные, заметки, IP/User-Agent и тексты уведомлений очищены. Сохранены только
          обезличенные статистические показатели и запись аудита.
        </p>
      </div>

      <div class="min-w-0 space-y-4">
        <section class="ui-panel wrap-anywhere">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="min-w-0">
              <h2 class="text-label text-ink-secondary">
                {{ lead.customerName || (lead.canonicalPhone ? 'Гость' : leadTitle) }}
              </h2>
              <p v-if="!lead.isErased" class="mt-0.5 text-section font-semibold tabular-nums">
                <a
                  v-if="lead.canonicalPhone"
                  :href="'tel:' + lead.canonicalPhone"
                  class="rounded-control hover:text-accent hover:underline"
                  >{{ lead.phoneFormatted }}</a
                >
                <template v-else>{{ lead.phoneFormatted }}</template>
              </p>
            </div>
            <span ref="certificateStatus" tabindex="-1" class="rounded-control">
              <UiBadge :tone="formatEntitlementStatusRu(lead.status).tone">
                {{
                  formatEntitlementStatusRu(lead.status, lead.event ? ARRIVAL_LABEL : undefined)
                    .label
                }}
              </UiBadge>
            </span>
          </div>
          <div
            v-if="lead.email || lead.messenger || lead.visitType"
            class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-label text-ink-secondary"
          >
            <span v-if="lead.email">{{ lead.email }}</span>
            <span v-if="lead.messenger">Мессенджер · {{ lead.messenger }}</span>
            <span v-if="lead.visitType">Визит · {{ lead.visitType }}</span>
          </div>
          <p class="mt-4 text-data">
            <NuxtLink
              :to="'/admin/campaigns/' + lead.campaignId + '/edit'"
              class="hover:text-accent hover:underline"
            >
              {{ lead.campaignName }}
            </NuxtLink>
          </p>
          <p class="mt-1 text-label text-ink-secondary">
            <template v-if="lead.giftChannel"
              >Получен {{ claimedBy[lead.giftChannel] }} ·
            </template>
            {{ lead.issuedAtMsk }}
          </p>
          <div class="mt-4 flex flex-col items-start gap-3 border-t border-border pt-4">
            <div class="flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 class="min-w-0 flex-auto text-body font-semibold sm:basis-1/2 sm:text-section">
                {{ formatPrizeHeading(lead.prizeNominal, lead.prizeTitle) }}
              </h2>
              <div>
                <span class="font-mono text-data tabular-nums">{{ lead.code }}</span>
                <p class="text-label text-ink-secondary sm:text-right">
                  {{ lead.codeMode === 'STATIC' ? 'Общий код' : 'Индивидуальный код' }}
                </p>
              </div>
            </div>
            <p v-if="lead.event" class="flex gap-2 text-data font-medium text-pretty text-ink">
              <CalendarDays class="mt-px size-4.5 shrink-0 text-ink-secondary" aria-hidden="true" />
              {{ typo(eventDayLabel(lead.event) + ' · ' + lead.event.place) }}
            </p>
            <CertificateTerms :item="lead" class="text-data" />

            <LeadCertificateActions
              v-if="!lead.isErased && lead.status !== 'VOIDED'"
              :key="lead.entitlementId"
              :lead="lead"
              @saved="refreshCertificate"
            />
          </div>

          <dl
            v-if="lead.redeemedAtMsk || lead.voidedAtMsk"
            class="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 text-data wrap-anywhere sm:grid-cols-2"
          >
            <div v-if="lead.redeemedAtMsk">
              <dt class="text-label text-ink-secondary">
                {{ lead.event ? 'Приход' : 'Погашение' }}
              </dt>
              <dd class="mt-0.5 text-ink tabular-nums">
                {{ lead.redeemedAtMsk }} ({{ lead.redeemedBy || 'сотрудник' }})
                <span v-if="lead.redemptionNote" class="block text-ink-secondary">
                  «{{ lead.redemptionNote }}»
                </span>
              </dd>
            </div>
            <div v-if="lead.voidedAtMsk">
              <dt class="text-label text-ink-secondary">Аннулирование</dt>
              <!-- The badge carries the status colour; the event's facts stay ink. -->
              <dd class="mt-0.5 text-ink tabular-nums">
                {{ lead.voidedAtMsk }} ({{ lead.voidedBy || 'администратор' }})
                <span v-if="lead.voidReason" class="block text-ink"
                  >Причина: {{ humanReason(lead.voidReason) }}</span
                >
              </dd>
            </div>
          </dl>
        </section>

        <LeadFollowUp v-if="!lead.isErased" :key="lead.opaqueId" :lead="lead" @saved="refresh()" />
        <details class="ui-panel group py-2 sm:py-3">
          <summary class="ui-disclosure text-body font-semibold text-ink">
            История сертификата
            <ChevronDown
              aria-hidden="true"
              class="size-4 transition-transform duration-[var(--duration-fast)] group-open:rotate-180"
            />
          </summary>
          <p v-if="lead.audit.length === 0" class="mt-2 text-label text-ink-secondary">
            Событий по этому сертификату пока нет.
          </p>
          <div v-else class="mt-3 divide-y divide-border text-label">
            <div
              v-for="a in lead.audit"
              :key="a.id"
              class="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0"
            >
              <div>
                <p class="font-medium text-ink">
                  <span class="text-accent">{{ formatAuditActionRu(a.action) }}</span> ·
                  {{ a.actorName }}
                </p>
                <p v-if="a.reason" class="mt-0.5 text-ink-secondary">
                  Причина: {{ humanReason(a.reason) }}
                </p>
              </div>
              <span class="text-label text-ink-secondary tabular-nums">{{ a.timestampMsk }}</span>
            </div>
          </div>
        </details>
      </div>

      <!-- Telegram Deliveries + Attribution + Personal data -->
      <aside class="min-w-0 space-y-4" aria-label="Каналы и персональные данные">
        <section
          v-if="lead.telegramConfigured || lead.deliveries.length"
          id="clinic-chat"
          tabindex="-1"
          class="ui-panel scroll-mt-4"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-body font-semibold text-ink">Чат клиники</h2>
            <UiButton
              v-if="!lead.isErased && lead.telegramConfigured"
              variant="ghost"
              :loading="retryingTg"
              @click="handleTelegramRetry"
            >
              <RefreshCw aria-hidden="true" class="size-4" />
              <span>{{ lead.deliveries.length ? 'Повторить' : 'Отправить' }}</span>
            </UiButton>
          </div>

          <NuxtLink
            v-if="chatFailed"
            to="/admin/settings"
            class="mt-2 inline-flex min-h-target items-center text-data font-medium text-accent hover:underline dense:min-h-9"
            >Проверить подключение</NuxtLink
          >
          <div v-if="lead.deliveries.length === 0" class="mt-3 text-label text-ink-secondary">
            Уведомление в Telegram не отправляли.
          </div>
          <div v-else class="mt-3 divide-y divide-border text-label">
            <div v-for="d in lead.deliveries" :key="d.id" class="py-2.5 first:pt-0 last:pb-0">
              <div class="flex items-center justify-between gap-2">
                <span class="min-w-0 font-mono text-label wrap-anywhere text-ink"
                  >Чат {{ d.chatId }}</span
                >
                <UiBadge :tone="formatTelegramDeliveryStatusRu(d.status).tone" size="sm">
                  {{ formatTelegramDeliveryStatusRu(d.status).label }}
                </UiBadge>
              </div>
              <p class="mt-1 text-label text-ink-secondary tabular-nums">
                Обновлено: {{ d.updatedAtMsk }} · попыток: {{ d.attemptCount }} из
                {{ d.maxAttempts }}
              </p>
              <p
                v-if="d.lastError"
                class="mt-2 rounded-control border border-status-danger-border bg-status-danger-bg p-3 text-label wrap-anywhere text-status-danger"
              >
                {{ d.lastError }}
              </p>
            </div>
          </div>
        </section>

        <section class="ui-panel">
          <h2 class="text-body font-semibold text-ink">Источник заявки</h2>
          <dl class="mt-3 space-y-2 text-data wrap-anywhere">
            <div>
              <dt class="text-label text-ink-secondary">Источник</dt>
              <dd class="font-medium text-ink">
                {{ placementName(lead.attribution.utmSource) }}
              </dd>
            </div>
            <div v-if="lead.attribution.utmMedium && lead.attribution.utmMedium !== '—'">
              <dt class="text-label text-ink-secondary">Канал</dt>
              <dd class="font-medium text-ink">{{ mediumName(lead.attribution.utmMedium) }}</dd>
            </div>
            <div v-if="lead.attribution.utmCampaign && lead.attribution.utmCampaign !== '—'">
              <dt class="text-label text-ink-secondary">Рекламная кампания</dt>
              <dd class="font-medium text-ink">{{ lead.attribution.utmCampaign }}</dd>
            </div>
            <div>
              <dt class="text-label text-ink-secondary">Устройство</dt>
              <dd class="font-medium text-ink">
                {{ formatDeviceTypeRu(lead.attribution.deviceType) }}
              </dd>
            </div>
          </dl>
        </section>

        <section v-if="!lead.isErased" class="ui-panel">
          <h2 class="mb-3 text-body font-semibold text-ink">Персональные данные</h2>
          <div class="-ms-3 flex flex-col items-start gap-1">
            <LeadConsentProof :lead="lead" />
            <UiButton variant="danger-quiet" @click="eraseOpen = true">
              <span>Удалить персональные данные</span>
            </UiButton>
          </div>
        </section>
      </aside>
    </div>

    <EraseDataDialog
      v-if="lead && !lead.isErased"
      v-model:open="eraseOpen"
      title="Удалить данные из заявки?"
      :busy="actionBusy"
      :active-certificates="lead.status === 'ISSUED' ? 1 : 0"
      @confirm="handleEraseLead"
    >
      <span class="font-medium text-ink">{{ leadTitle }}</span>
      <span class="font-mono text-data">{{ lead.code }}</span>
    </EraseDataDialog>
  </AdminShell>
</template>
