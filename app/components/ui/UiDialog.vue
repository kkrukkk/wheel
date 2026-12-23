<script setup lang="ts">
import { typo } from '~~/shared/domain/typography'
import { X } from '@lucide/vue'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { getLastPressed, trackLastPressed } from '~/utils/lastPressed'
import { useToast } from '~/composables/useToast'

const props = withDefaults(
  defineProps<{
    title: string
    description?: string
    size?: 'sm' | 'md' | 'lg'
    dismissible?: boolean
    mobileSheet?: boolean
    /**
     * Where focus goes on close when the result replaced the opener (a redeemed card,
     * a deleted row). Falls back to the opener, then to Reka's default.
     */
    returnFocus?: () => HTMLElement | null | undefined
  }>(),
  {
    description: undefined,
    size: 'md',
    dismissible: true,
    returnFocus: undefined,
  }
)

const open = defineModel<boolean>('open', { default: false })
const { dismissConfirmations } = useToast()
const body = ref<HTMLElement | null>(null)
const bodyScrollable = ref(false)
let opener: HTMLElement | null = null
if (import.meta.client) trackLastPressed()

watch(
  body,
  (element, _, onCleanup) => {
    bodyScrollable.value = false
    if (!element) return
    const measure = () => {
      bodyScrollable.value = element.scrollHeight > element.clientHeight
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    onCleanup(() => observer.disconnect())
  },
  { flush: 'post' }
)

/** A menu item disappears with its menu: return focus to the button that opened the menu. */
function resolveOpener(active: HTMLElement): HTMLElement {
  const menu = active.closest<HTMLElement>('[role="menu"]')
  if (menu?.id) {
    const trigger = document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(menu.id)}"]`)
    if (trigger) return trigger
  }
  return active
}

watch(
  open,
  (visible) => {
    if (!visible || !import.meta.client) return
    // A previous success message can cover the dialog actions on a short screen.
    dismissConfirmations()
    const active = document.activeElement
    const candidate =
      getLastPressed() ??
      (active instanceof HTMLElement && active !== document.body ? active : null)
    // Reopened while the previous dialog is still animating out: focus is inside the closing
    // panel, which is about to disappear. Keep the opener from the first opening.
    if (candidate?.closest('[role="dialog"][data-state="closed"]') && opener?.isConnected) return
    opener = candidate ? resolveOpener(candidate) : null
  },
  { flush: 'sync', immediate: true }
)

function restoreFocus(event: Event) {
  const preferred = props.returnFocus?.()
  const target = preferred?.isConnected ? preferred : opener?.isConnected ? opener : null
  if (target) {
    event.preventDefault()
    target.focus({ preventScroll: true })
  }
  opener = null
}

// On a short screen the whole dialog scrolls. Reka wraps Tab with preventScroll.
function revealFocus(event: FocusEvent) {
  const panel = event.currentTarget as HTMLElement
  const target = event.target
  if (!(target instanceof HTMLElement) || panel.scrollHeight <= panel.clientHeight) return
  const bounds = panel.getBoundingClientRect()
  const rect = target.getBoundingClientRect()
  if (rect.top < bounds.top || rect.bottom > bounds.bottom)
    target.scrollIntoView({ block: 'nearest' })
}

function guardDismiss(event: Event) {
  if (!props.dismissible) event.preventDefault()
}

const maxWidthClass = computed(() => {
  if (props.size === 'sm') return 'max-w-sm'
  if (props.size === 'lg') return 'max-w-2xl'
  return 'max-w-lg'
})
</script>

<template>
  <DialogRoot v-model:open="open">
    <DialogPortal to="body">
      <DialogOverlay class="reme-overlay fixed inset-0 z-overlay bg-scrim/45" />
      <DialogContent
        v-bind="description || $slots.description ? {} : { 'aria-describedby': undefined }"
        class="dialog-panel fixed top-1/2 left-1/2 z-dialog flex max-h-[min(88dvh,calc(100dvh-2*max(1rem,env(safe-area-inset-top),env(safe-area-inset-bottom))))] w-[calc(100%-2*max(1rem,env(safe-area-inset-left),env(safe-area-inset-right)))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-card border border-border bg-surface p-4 text-ink shadow-[var(--shadow-popover)] focus:outline-none sm:p-6"
        :class="[maxWidthClass, { 'dialog-sheet': mobileSheet }]"
        @focusin="revealFocus"
        @escape-key-down="guardDismiss"
        @interact-outside="guardDismiss"
        @close-auto-focus="restoreFocus"
      >
        <!-- The close button owns the title row only; the description takes the full width. -->
        <div class="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4">
          <DialogTitle
            class="min-w-0 pt-px text-section font-semibold text-balance text-ink wrap-anywhere"
          >
            {{ typo(title) }}
          </DialogTitle>
          <DialogClose
            data-dialog-close
            aria-label="Закрыть диалог"
            :disabled="!dismissible"
            class="-mt-2 dense:-mt-1 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-secondary transition-colors duration-[var(--duration-fast)] disabled:pointer-events-none disabled:opacity-45 dense:size-9 hover:bg-surface-elevated hover:text-ink"
          >
            <X aria-hidden="true" class="size-4" />
          </DialogClose>
          <DialogDescription
            v-if="description || $slots.description"
            class="col-span-2 mt-1 text-body text-pretty text-ink-secondary wrap-anywhere dense:text-data"
          >
            <slot name="description">{{ typo(description) }}</slot>
          </DialogDescription>
        </div>

        <div
          v-if="$slots.default"
          ref="body"
          :tabindex="bodyScrollable ? 0 : undefined"
          class="dialog-body -mx-1 mt-3 min-h-0 overflow-y-auto overscroll-contain px-1 py-1 text-data focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus sm:mt-4"
        >
          <slot />
        </div>

        <div
          v-if="$slots.footer"
          class="flex shrink-0 flex-wrap items-center justify-end gap-2"
          :class="bodyScrollable ? 'mt-2 border-t border-border pt-4' : 'mt-5'"
        >
          <slot name="footer" />
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
@media (max-width: 40rem) and (min-height: 30rem) {
  .dialog-sheet {
    top: auto;
    bottom: 0;
    translate: -50% 0;
    width: 100%;
    max-height: calc(100dvh - max(1rem, env(safe-area-inset-top)));
    max-width: none;
    border-end-start-radius: 0;
    border-end-end-radius: 0;
    padding-bottom: max(1rem, env(safe-area-inset-bottom));
  }
}

/* In landscape the title and actions can take up nearly the entire screen.
   Keep the confirmation details readable by scrolling the whole panel. */
@media (max-height: 30rem) {
  .dialog-panel {
    overflow-y: auto;
    overscroll-behavior: contain;
    padding-block: 1rem;
  }

  .dialog-body {
    flex-shrink: 0;
    overflow: visible;
  }
}

.dialog-panel[data-state='open'] {
  animation: reme-pop-in var(--duration-base) var(--ease-out-standard);
}

.dialog-panel[data-state='closed'] {
  animation: reme-pop-out var(--duration-fast) var(--ease-out-standard) both;
}

/* A bottom sheet stays attached to the bottom edge, including during dismissal. */
@media (max-width: 40rem) and (min-height: 30rem) and (prefers-reduced-motion: no-preference) {
  @keyframes sheet-enter {
    from {
      transform: translateY(100%);
    }
  }

  @keyframes sheet-exit {
    to {
      transform: translateY(100%);
    }
  }

  .dialog-sheet[data-state='open'] {
    animation-name: sheet-enter;
  }

  .dialog-sheet[data-state='closed'] {
    animation: sheet-exit var(--duration-fast) ease-in both;
  }
}
</style>
