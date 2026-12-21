<script setup lang="ts">
import { Search, ShieldAlert, Trash2 } from '@lucide/vue'
import UiBadge from '~/components/ui/UiBadge.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import { extractApiErrorMessage } from '~/composables/useStaffAuth'
import { useToast } from '~/composables/useToast'
import { formatEntitlementStatusRu } from '~~/shared/domain/entitlement-state'
import { normalizePhoneToE164 } from '~~/shared/domain/phone'
interface DsarPreviewDTO {
  previewRevision: string
  canonicalPhone: string
  phoneFormatted: string
  activeEntitlementCount: number
  matches: Array<{
    opaqueId: string
    customerName: string
    campaignName: string
    code: string
    status: string
  }>
}

const toast = useToast()

const days = defineModel<number>({ required: true })
const revision = defineModel<number>('revision', { required: true })
const savingRetention = ref(false)
async function saveRetentionOnly() {
  if (savingRetention.value) return
  savingRetention.value = true
  try {
    const saved = await $fetch<{ revision: number }>('/api/admin/settings', {
      method: 'PATCH',
      body: {
        revision: revision.value,
        dataRetentionDays: days.value,
      },
    })
    revision.value = saved.revision
    toast.success('Срок хранения сохранён')
  } catch (err) {
    toast.error('Не удалось сохранить срок хранения', extractApiErrorMessage(err))
  } finally {
    savingRetention.value = false
  }
}

const dsarPhone = ref('')
const dsarPreview = ref<DsarPreviewDTO | null>(null)
const dsarLoading = ref(false)
const dsarConfirmOpen = ref(false)
const dsarErasing = ref(false)

const retentionOptions = [
  { value: '90', label: '90 дней' },
  { value: '180', label: '180 дней' },
  { value: '365', label: '365 дней' },
  { value: '730', label: '730 дней (2 года)' },
]

const retentionSelectValue = computed({
  get: () => String(days.value),
  set: (v: string) => {
    days.value = Number(v) || 365
  },
})

let searchId = 0
watch(
  dsarPhone,
  () => {
    searchId++
    dsarPreview.value = null
    dsarConfirmOpen.value = false
    dsarLoading.value = false
  },
  { flush: 'sync' }
)
async function previewDsarPhone() {
  if (!dsarPhone.value.trim() || dsarLoading.value) return
  const id = ++searchId
  const phone = normalizePhoneToE164(dsarPhone.value)
  if (!phone) {
    toast.error('Проверьте номер телефона')
    return
  }
  dsarLoading.value = true
  dsarPreview.value = null
  try {
    const preview = await $fetch<DsarPreviewDTO>('/api/admin/privacy/erase-preview', {
      method: 'POST',
      body: { phone },
    })
    if (id === searchId && preview.canonicalPhone === phone) dsarPreview.value = preview
  } catch (err) {
    if (id === searchId) toast.error('Ошибка поиска по номеру', extractApiErrorMessage(err))
  } finally {
    if (id === searchId) dsarLoading.value = false
  }
}

async function confirmDsarErase() {
  if (
    !dsarPreview.value ||
    dsarErasing.value ||
    dsarPreview.value.canonicalPhone !== normalizePhoneToE164(dsarPhone.value)
  )
    return
  dsarErasing.value = true
  try {
    const res = await $fetch<{
      erasedLeads: number
      voidedEntitlements: number
      scrubbedDeliveries: number
    }>('/api/admin/privacy/erase-by-phone', {
      method: 'POST',
      body: {
        phone: dsarPreview.value.canonicalPhone,
        previewRevision: dsarPreview.value.previewRevision,
        confirmVoidActive: true,
      },
    })
    dsarConfirmOpen.value = false
    dsarPreview.value = null
    dsarPhone.value = ''
    toast.success(
      'Персональные данные удалены',
      `Заявок очищено: ${res.erasedLeads}, сертификатов аннулировано: ${res.voidedEntitlements}`
    )
  } catch (err) {
    toast.error('Не удалось удалить данные', extractApiErrorMessage(err))
    if ((err as { statusCode?: number }).statusCode === 409) {
      dsarConfirmOpen.value = false
      await previewDsarPhone()
    }
  } finally {
    dsarErasing.value = false
  }
}
</script>
<template>
  <section class="mt-5 grid grid-cols-1 items-start gap-4 lg:grid-cols-2 lg:gap-5">
    <div class="ui-panel">
      <h2 class="text-body font-semibold text-ink">Хранение контактных данных</h2>
      <p class="mt-1 text-label text-pretty text-ink-secondary">
        Срок начинается в день выдачи сертификата. При сокращении срока старые контакты удалятся
        безвозвратно при ближайшей очистке.
      </p>

      <div class="mt-4 space-y-3">
        <UiSelect
          v-model="retentionSelectValue"
          :disabled="savingRetention"
          label="Срок хранения заявок"
          :options="retentionOptions"
        />
        <UiButton variant="secondary" :loading="savingRetention" @click="saveRetentionOnly">
          Сохранить срок
        </UiButton>
      </div>
    </div>

    <div class="ui-panel">
      <h2 class="text-body font-semibold text-ink">Удаление данных пациента по запросу</h2>
      <p
        class="mt-4 rounded-control border border-status-danger-border bg-status-danger-bg p-3 text-data text-status-danger"
      >
        При удалении действующие сертификаты пациента будут аннулированы. Отменить это действие
        нельзя.
      </p>

      <form class="mt-4 grid justify-items-start gap-3" @submit.prevent="previewDsarPhone">
        <div class="w-full">
          <UiInput
            v-model="dsarPhone"
            type="tel"
            :maxlength="32"
            autocomplete="off"
            placeholder="+7 (900) 000-00-00"
            label="Телефон пациента для поиска записей"
          />
        </div>
        <UiButton type="submit" :loading="dsarLoading" :disabled="!dsarPhone.trim()"
          ><Search aria-hidden="true" class="size-4" />Найти записи</UiButton
        >
      </form>

      <div v-if="dsarPreview" class="mt-4 rounded-control bg-surface-subtle p-4 text-caption">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="font-semibold text-ink tabular-nums">
            Номер: {{ dsarPreview.phoneFormatted }} — найдено заявок:
            {{ dsarPreview.matches.length }}
          </p>
          <UiBadge v-if="dsarPreview.activeEntitlementCount > 0" tone="warning" size="sm">
            Действующих сертификатов: {{ dsarPreview.activeEntitlementCount }}
          </UiBadge>
        </div>

        <p v-if="dsarPreview.matches.length === 0" class="mt-2 text-ink-secondary">
          Персональных данных по этому номеру не найдено.
        </p>

        <template v-else>
          <ul class="mt-3 divide-y divide-border">
            <li
              v-for="m in dsarPreview.matches"
              :key="m.opaqueId"
              class="flex items-center justify-between gap-2 py-1.5"
            >
              <span class="min-w-0 wrap-anywhere">
                <strong>{{ m.customerName }}</strong> · {{ m.campaignName }} ·
                <span class="font-mono">{{ m.code }}</span>
              </span>
              <UiBadge :tone="formatEntitlementStatusRu(m.status).tone" size="sm">
                {{ formatEntitlementStatusRu(m.status).label }}
              </UiBadge>
            </li>
          </ul>

          <div class="mt-4 flex justify-end">
            <UiButton variant="danger-quiet" @click="dsarConfirmOpen = true">
              <Trash2 aria-hidden="true" class="size-4" />
              <span>Удалить данные по номеру</span>
            </UiButton>
          </div>
        </template>
      </div>
    </div>
  </section>

  <!-- Phone Erase Confirmation -->
  <UiDialog
    v-model:open="dsarConfirmOpen"
    :dismissible="!dsarErasing"
    title="Удалить данные пациента?"
    description="Действующие сертификаты по этому номеру будут аннулированы, а имя, телефон и тексты уведомлений удалены без возможности восстановления."
    size="sm"
  >
    <div
      v-if="dsarPreview"
      class="rounded-control border border-status-danger-border bg-status-danger-bg p-3 text-caption text-status-danger"
    >
      <div class="flex items-start gap-2">
        <ShieldAlert aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
        <span>
          Телефон <strong>{{ dsarPreview.phoneFormatted }}</strong> · заявок:
          {{ dsarPreview.matches.length }} · действующих сертификатов к аннулированию:
          {{ dsarPreview.activeEntitlementCount }}.
        </span>
      </div>
    </div>
    <template #footer>
      <UiButton variant="secondary" :disabled="dsarErasing" @click="dsarConfirmOpen = false"
        >Отмена</UiButton
      >
      <UiButton variant="danger" :loading="dsarErasing" @click="confirmDsarErase">
        Удалить безвозвратно
      </UiButton>
    </template>
  </UiDialog>
</template>
