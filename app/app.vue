<script setup lang="ts">
import UiToast from '~/components/ui/UiToast.vue'

// Dialogs, menus and toasts portal to <body>; on staff routes they must
// resolve the admin tokens, not the warm :root defaults.
const route = useRoute()
const bodySurface = computed(() =>
  route.path.startsWith('/admin') || route.path.startsWith('/design-gallery') ? 'admin' : undefined
)
useHead({ bodyAttrs: { 'data-surface': bodySurface } })

// Staff fields can sit in a scrolling editor or dialog, not just in the document.
onMounted(() => {
  const viewport = window.visualViewport
  if (!viewport || window.self !== window.top) return
  const revealField = () => {
    if (!bodySurface.value || viewport.scale !== 1) return
    const field = document.activeElement?.closest<HTMLElement>('.ui-field')
    if (field && field.getBoundingClientRect().bottom > viewport.offsetTop + viewport.height) {
      field.scrollIntoView({ block: 'center' })
    }
  }
  viewport.addEventListener('resize', revealField)
  onBeforeUnmount(() => viewport.removeEventListener('resize', revealField))
})
</script>

<template>
  <NuxtPage />
  <UiToast />
</template>
