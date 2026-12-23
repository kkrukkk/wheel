<script setup lang="ts">
import UiButton from '~/components/ui/UiButton.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import { pluralRu } from '~~/shared/domain/typography'

defineProps<{
  title: string
  busy: boolean
  activeCertificates: number
}>()
const open = defineModel<boolean>('open', { required: true })
defineEmits<{ confirm: [] }>()
</script>

<template>
  <UiDialog v-model:open="open" :title="title" :dismissible="!busy">
    <template #description>
      <span class="flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
        <slot />
      </span>
    </template>

    <div class="space-y-3 border-t border-border pt-4 text-pretty">
      <p v-if="activeCertificates === 1" class="font-semibold">Сертификат будет аннулирован.</p>
      <p v-else-if="activeCertificates" class="font-semibold">
        Аннулируем {{ activeCertificates }}&nbsp;{{
          pluralRu(
            activeCertificates,
            'действующий сертификат',
            'действующих сертификата',
            'действующих сертификатов'
          )
        }}.
      </p>
      <p v-else>Действующих сертификатов нет.</p>
      <p>
        Удалим имя, контакты, заметки, IP‑адрес и&nbsp;данные браузера. Отменим отправку
        уведомлений. Восстановить данные будет нельзя.
      </p>
    </div>
    <template #footer>
      <UiButton variant="secondary" :disabled="busy" @click="open = false">Отмена</UiButton>
      <UiButton variant="danger" :loading="busy" @click="$emit('confirm')">
        Удалить безвозвратно
      </UiButton>
    </template>
  </UiDialog>
</template>
