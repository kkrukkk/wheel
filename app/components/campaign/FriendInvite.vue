<script setup lang="ts">
import { copyTextSafely } from '~/utils/clipboard'
import { friendPath } from '~~/shared/domain/attribution'

/** Sends a friend the campaign's own address. It carries no guest data and promises no reward. */
const props = defineProps<{ slug: string; title: string }>()

const url = computed(
  () => String(useRuntimeConfig().public.appOrigin).replace(/\/$/, '') + friendPath(props.slug)
)
const copied = ref(false)
const failed = ref(false)
let timer: number | undefined
onBeforeUnmount(() => window.clearTimeout(timer))

async function invite() {
  failed.value = false
  // A phone has its own share sheet. An embedded page may not open it and copies the link instead.
  if ('share' in navigator && window.matchMedia('(pointer: coarse)').matches) {
    try {
      return await navigator.share({ title: props.title, url: url.value })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
    }
  }
  copied.value = await copyTextSafely(url.value)
  failed.value = !copied.value
  window.clearTimeout(timer)
  timer = window.setTimeout(() => (copied.value = false), 2200)
}
</script>

<template>
  <button type="button" class="campaign-text-link" @click="invite">
    {{ copied ? 'Ссылка скопирована' : 'Позвать подругу' }}
  </button>
  <span role="status" class="sr-only">{{ copied ? 'Ссылка скопирована' : '' }}</span>
  <p v-if="failed" role="alert" class="w-full text-center text-label select-all wrap-anywhere">
    {{ url }}
  </p>
</template>
