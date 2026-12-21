<script setup lang="ts">
import { botLabels } from '~~/shared/domain/gift-delivery'
import { ChevronDown, Printer } from '@lucide/vue'
import UiBadge from '~/components/ui/UiBadge.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import type { LeadDetailDTO } from '~~/shared/domain/lead-detail'
defineProps<{ lead: Pick<LeadDetailDTO, 'opaqueId' | 'code' | 'consentSnapshot'> }>()
const consentOpen = ref(false)
function printConsent() {
  if (import.meta.client) {
    window.print()
  }
}
</script>

<template>
  <UiButton variant="ghost" @click="consentOpen = true">
    <span>Подтверждение согласия</span>
  </UiButton>
  <UiDialog v-model:open="consentOpen" title="Подтверждение согласия" size="md">
    <div class="consent-proof space-y-2.5 text-label tabular-nums">
      <div class="flex items-center justify-between gap-2">
        <span class="text-ink-secondary">Согласие на обработку ПДн (152‑ФЗ)</span>
        <UiBadge :tone="lead.consentSnapshot.pdnAccepted ? 'success' : 'danger'" size="sm">
          {{ lead.consentSnapshot.pdnAccepted ? 'Получено' : 'Нет' }}
        </UiBadge>
      </div>
      <p v-if="lead.consentSnapshot.consentSource" class="text-ink-secondary">
        {{
          lead.consentSnapshot.consentSource === 'web'
            ? 'Получено на странице акции'
            : 'Получено в чате ' + botLabels[lead.consentSnapshot.consentSource]
        }}
      </p>
      <p v-if="lead.consentSnapshot.pdnConsentText" class="text-ink-secondary">
        {{ lead.consentSnapshot.pdnConsentText }}
      </p>
      <!-- Reminders are no longer asked; the row stays for a consent given and withdrawn earlier. -->
      <div
        v-if="
          lead.consentSnapshot.marketingConsentText || lead.consentSnapshot.marketingChangedAtMsk
        "
        class="flex items-center justify-between gap-2"
      >
        <span class="text-ink-secondary">Согласие на звонок о подарке</span>
        <UiBadge :tone="lead.consentSnapshot.marketingAccepted ? 'success' : 'neutral'" size="sm">
          {{ lead.consentSnapshot.marketingAccepted ? 'Получено' : 'Не дано' }}
        </UiBadge>
      </div>
      <p v-if="lead.consentSnapshot.marketingConsentText" class="text-ink-secondary">
        {{ lead.consentSnapshot.marketingConsentText }}
      </p>
      <p v-if="lead.consentSnapshot.marketingChangedAtMsk" class="text-ink-secondary">
        {{
          lead.consentSnapshot.marketingAccepted ? 'Дано на сертификате' : 'Отозвано на сертификате'
        }}
        {{ lead.consentSnapshot.marketingChangedAtMsk }}
      </p>
      <div class="space-y-1 border-t border-border pt-2.5">
        <p><strong>Дата фиксации:</strong> {{ lead.consentSnapshot.capturedAtMsk }}</p>
        <p>
          <strong>ID заявки:</strong> <span class="font-mono">{{ lead.opaqueId }}</span>
        </p>
        <p>
          <strong>Код сертификата:</strong> <span class="font-mono">{{ lead.code }}</span>
        </p>
        <p><strong>IP-адрес:</strong> {{ lead.consentSnapshot.ipAddress }}</p>
        <p class="break-all"><strong>User-Agent:</strong> {{ lead.consentSnapshot.userAgent }}</p>
        <p class="break-all">
          <strong>SHA-256 реквизитов согласий и условий акции:</strong>
          {{ ' ' }}<span class="font-mono">{{ lead.consentSnapshot.policySha256 }}</span>
        </p>
        <p class="break-all">
          <strong>Согласие ПДн:</strong> {{ lead.consentSnapshot.pdnConsentUrl }}
        </p>
        <p class="break-all">
          <strong>Политика конфиденциальности:</strong>
          {{ ' ' }}{{ lead.consentSnapshot.privacyPolicyUrl }}
        </p>
        <p v-if="lead.consentSnapshot.advertisingConsentUrl" class="break-all">
          <strong>Рекламное согласие:</strong> {{ lead.consentSnapshot.advertisingConsentUrl }}
        </p>
        <details
          v-for="document in lead.consentSnapshot.documents"
          :key="document.label"
          class="group"
        >
          <summary class="ui-disclosure">
            {{ document.label }}
            <ChevronDown
              aria-hidden="true"
              class="no-print size-4 shrink-0 transition-transform duration-[var(--duration-fast)] group-open:rotate-180"
            />
          </summary>
          <p class="whitespace-pre-wrap wrap-anywhere text-ink-secondary">
            {{ document.content }}
          </p>
        </details>
        <p v-if="!lead.consentSnapshot.documents.length" class="text-ink-secondary">
          Для этой редакции доступны только реквизиты документов.
        </p>
      </div>
    </div>

    <template #footer>
      <UiButton variant="secondary" class="no-print" @click="consentOpen = false">
        Закрыть
      </UiButton>
      <UiButton variant="primary" class="no-print" @click="printConsent">
        <Printer aria-hidden="true" class="size-4" />
        <span>Печать / PDF</span>
      </UiButton>
    </template>
  </UiDialog>
</template>

<style>
@media print {
  body:has(.consent-proof) > :not(:has(.consent-proof)) {
    display: none !important;
  }

  body:has(.consent-proof) {
    overflow: visible !important;
  }

  [role='dialog']:has(.consent-proof) {
    position: static;
    display: block;
    width: auto;
    max-width: none;
    max-height: none;
    overflow: visible;
    translate: none;
    border: 0;
    box-shadow: none;
  }

  .consent-proof details::details-content {
    content-visibility: visible;
  }

  [role='dialog']:has(.consent-proof) :is([data-dialog-close], :has(> button.no-print)) {
    display: none;
  }

  [role='dialog'] :has(> .consent-proof) {
    overflow: visible;
  }
}
</style>
