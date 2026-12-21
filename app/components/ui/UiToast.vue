<script setup lang="ts">
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from '@lucide/vue'
import { useToast, type ToastTone } from '~/composables/useToast'
import { typo } from '~~/shared/domain/typography'

const { toasts, dismiss } = useToast()
const stack = useTemplateRef('stack')
const atTop = ref(false)

// Move the notification out of the way when keyboard focus reaches its edge of the screen.
function avoidFocus() {
  const area = stack.value
  const active = document.activeElement
  if (!area || !active || area.contains(active) || active === document.body) return
  const box = area.getBoundingClientRect()
  const target = active.getBoundingClientRect()
  if (target.right <= box.left || target.left >= box.right) return
  if (target.bottom > box.top && target.top < box.bottom) {
    atTop.value = target.top + target.bottom > window.innerHeight
  }
}
watch(
  toasts,
  (items, _, onCleanup) => {
    if (!items.length) {
      atTop.value = false
      return
    }
    avoidFocus()
    document.addEventListener('focusin', avoidFocus)
    onCleanup(() => document.removeEventListener('focusin', avoidFocus))
  },
  { flush: 'post' }
)

function toneStyle(tone: ToastTone) {
  switch (tone) {
    case 'success':
      return {
        wrap: 'border-status-success-border bg-surface text-ink',
        icon: CheckCircle2,
        iconClass: 'text-status-success',
      }
    case 'warning':
      return {
        wrap: 'border-status-warning-border bg-surface text-ink',
        icon: AlertTriangle,
        iconClass: 'text-status-warning',
      }
    case 'danger':
      return {
        wrap: 'border-status-danger-border bg-surface text-ink',
        icon: XCircle,
        iconClass: 'text-status-danger',
      }
    default:
      return {
        wrap: 'border-border bg-surface text-ink',
        icon: Info,
        iconClass: 'text-accent',
      }
  }
}
</script>

<template>
  <div
    ref="stack"
    role="status"
    aria-atomic="false"
    class="toast-stack no-print pointer-events-none fixed right-[max(1rem,env(safe-area-inset-right))] z-toast flex w-[calc(100%-max(1rem,env(safe-area-inset-left))-max(1rem,env(safe-area-inset-right)))] max-w-sm flex-col gap-2"
    :class="
      atTop
        ? 'top-[max(1rem,env(safe-area-inset-top))]'
        : 'bottom-[max(1rem,env(safe-area-inset-bottom))]'
    "
  >
    <TransitionGroup name="reme-toast">
      <div
        v-for="item in toasts"
        :key="item.id"
        class="pointer-events-auto flex items-start gap-2.5 rounded-card border p-3.5 shadow-[var(--shadow-popover)]"
        :class="toneStyle(item.tone).wrap"
      >
        <component
          :is="toneStyle(item.tone).icon"
          aria-hidden="true"
          class="mt-0.5 size-4 shrink-0"
          :class="toneStyle(item.tone).iconClass"
        />
        <div class="min-w-0 flex-1 text-label wrap-anywhere">
          <p class="text-body font-semibold text-balance text-ink">{{ typo(item.title) }}</p>
          <p v-if="item.description" class="mt-0.5 text-pretty text-ink-secondary">
            {{ typo(item.description) }}
          </p>
        </div>
        <button
          type="button"
          :aria-label="`Скрыть уведомление «${typo(item.title)}»`"
          class="-my-2 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-secondary transition-colors duration-[var(--duration-fast)] dense:size-9 hover:bg-surface-elevated hover:text-ink"
          @click="dismiss(item.id)"
        >
          <X aria-hidden="true" class="size-4" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style>
@media (min-width: 64rem) {
  /* Leave the editor's settings pane clear. */
  body:has([data-campaign-editor]) .toast-stack {
    right: auto;
    left: max(1rem, env(safe-area-inset-left));
  }
}
</style>
