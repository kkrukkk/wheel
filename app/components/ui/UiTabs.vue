<script setup lang="ts">
interface TabItem {
  id: string
  label: string
  compactLabel?: string
  count?: number | string
  /** Something on this tab needs fixing: a small dot, named for screen readers. */
  attention?: boolean
  disabled?: boolean
}

const props = withDefaults(
  defineProps<{
    modelValue: string
    items: TabItem[]
    variant?: 'underline' | 'segmented'
    size?: 'sm' | 'md'
    ariaLabel?: string
    /**
     * Wrap onto more rows instead of scrolling, for a short fixed set that must stay in view.
     * Tabs grow to fill each row, and every row keeps its own baseline.
     */
    wrap?: boolean
    /** Segmented only: fill the row and share spare space evenly, for a two- or three-way view switch. */
    stretch?: boolean
  }>(),
  {
    variant: 'underline',
    size: 'md',
    ariaLabel: 'Вкладки',
    wrap: false,
    stretch: false,
  }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const list = ref<HTMLElement | null>(null)
const tabStop = computed(() => {
  return (
    props.items.find((item) => item.id === props.modelValue && !item.disabled)?.id ??
    props.items.find((item) => !item.disabled)?.id
  )
})

// Overflow hint: fade only the edge that actually hides tabs. No fade on the server render.
const overflowStart = ref(false)
const overflowEnd = ref(false)

function measure() {
  const el = list.value
  if (!el || props.wrap) return
  const max = el.scrollWidth - el.clientWidth
  overflowStart.value = el.scrollLeft > 1
  overflowEnd.value = max - el.scrollLeft > 1
}

const fadeStyle = computed(() => {
  if (props.wrap || (!overflowStart.value && !overflowEnd.value)) return undefined
  const start = overflowStart.value ? 'transparent, black 2rem' : 'black, black'
  const end = overflowEnd.value ? 'black calc(100% - 2rem), transparent' : 'black, black'
  const mask = `linear-gradient(to right, ${start}, ${end})`
  return { maskImage: mask, WebkitMaskImage: mask }
})

/** Scroll the list itself (never the page) so the active tab sits clear of the faded edges. */
function revealActive(smooth: boolean) {
  const el = list.value
  const tab = el?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
  if (!el || !tab || el.scrollWidth <= el.clientWidth) return
  const pad = 32
  const left = tab.offsetLeft - pad
  const right = tab.offsetLeft + tab.offsetWidth + pad - el.clientWidth
  const target = left < el.scrollLeft ? left : right > el.scrollLeft ? right : null
  if (target === null) return
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollTo({ left: Math.max(0, target), behavior: smooth && !reduce ? 'smooth' : 'auto' })
}

let resizeObserver: ResizeObserver | null = null
onMounted(() => {
  if (!list.value || typeof ResizeObserver === 'undefined') return
  // The first resize notification runs after layout, even for a strip shown later.
  // Measuring synchronously here would lay out the whole page while it is mounting.
  let initial = true
  resizeObserver = new ResizeObserver(([entry]) => {
    if (props.wrap || !entry?.contentRect.width) return
    if (initial) revealActive(false)
    initial = false
    measure()
  })
  resizeObserver.observe(list.value)
})
onBeforeUnmount(() => resizeObserver?.disconnect())

// Separate sources compare by value: a parent re-render with a new items array must not
// scroll a hand-scrolled strip back to the active tab.
watch([() => props.modelValue, () => props.items.length, () => props.wrap], () => {
  // Wrapped tabs already fit. Measuring here would force layout of the newly mounted panel.
  if (props.wrap) return
  void nextTick(() => {
    revealActive(true)
    measure()
  })
})

function handleKeyboard(event: KeyboardEvent) {
  const tabs = Array.from(
    list.value?.querySelectorAll<HTMLButtonElement>('[role="tab"]:enabled') ?? []
  )
  if (!tabs.length) return

  const current = tabs.indexOf(event.target as HTMLButtonElement)
  let next: number
  switch (event.key) {
    case 'ArrowLeft':
      next = (current - 1 + tabs.length) % tabs.length
      break
    case 'ArrowRight':
      next = (current + 1) % tabs.length
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = tabs.length - 1
      break
    default:
      return
  }
  event.preventDefault()
  tabs[next]?.focus({ preventScroll: true })
  tabs[next]?.click()
}
</script>

<template>
  <div
    ref="list"
    role="tablist"
    :aria-label="ariaLabel"
    class="relative flex max-w-full min-w-0 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    :class="[
      items.some((item) => item.compactLabel) && '@container/tabs',
      variant === 'segmented'
        ? ['ui-segmented', stretch ? 'w-full' : 'w-fit']
        : wrap
          ? 'after:grow after:self-stretch after:border-b after:border-border after:content-[\'\']'
          : 'gap-1 border-b border-border',
      wrap ? 'flex-wrap' : '',
    ]"
    :style="fadeStyle"
    @keydown="handleKeyboard"
    @scroll.passive="measure"
  >
    <button
      v-for="item in items"
      :key="item.id"
      role="tab"
      type="button"
      :aria-selected="modelValue === item.id"
      :tabindex="tabStop === item.id ? 0 : -1"
      :disabled="item.disabled"
      class="relative gap-1.5 whitespace-nowrap"
      :class="[
        (wrap || stretch) && variant === 'segmented' ? 'grow' : '',
        stretch && variant === 'segmented' ? 'px-1' : 'shrink-0',
        item.compactLabel ? '@max-md/tabs:px-1 @max-md/tabs:text-label' : '',
        wrap && item.compactLabel && items.length === 4 ? '@max-[16rem]/tabs:basis-[45%]' : '',
        wrap && variant === 'underline' ? '@max-2xl:grow border-b border-border' : '',
        variant === 'segmented'
          ? !stretch && size !== 'sm' && 'px-3'
          : [
              'inline-flex items-center justify-center text-label font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50',
              size === 'sm'
                ? 'min-h-target px-2.5 dense:min-h-9'
                : 'min-h-target px-3 text-data dense:min-h-9',
              modelValue === item.id
                ? 'font-semibold text-accent'
                : 'text-ink-secondary hover:text-ink',
            ],
      ]"
      @click="emit('update:modelValue', item.id)"
    >
      <template v-if="item.compactLabel && item.compactLabel !== item.label">
        <span class="@md/tabs:hidden">{{ item.compactLabel }}</span>
        <span class="hidden @md/tabs:inline">{{ item.label }}</span>
      </template>
      <span v-else>{{ item.label }}</span>
      <span
        v-if="item.count !== undefined"
        :class="{ '@max-md/tabs:hidden': item.compactLabel }"
        class="text-caption text-ink-secondary tabular-nums"
      >
        {{ item.count }}
      </span>
      <span
        v-if="item.attention"
        class="size-1.5 shrink-0 rounded-full bg-status-danger forced-colors:bg-[CanvasText]"
      >
        <span class="sr-only">, нужно исправить</span>
      </span>
      <span
        v-if="variant === 'underline' && modelValue === item.id"
        aria-hidden="true"
        class="tab-indicator absolute inset-x-1.5 bottom-0 h-[2px] rounded-t-full bg-accent"
      />
    </button>
  </div>
</template>

<style scoped>
/* The underline grows out of the chosen tab: a quick cue for where the view switched. */
@keyframes tab-indicator-in {
  from {
    opacity: 0;
    transform: scaleX(0.4);
  }
}

.tab-indicator {
  animation: tab-indicator-in var(--duration-fast) var(--ease-out-standard) both;
}

@media (prefers-reduced-motion: reduce) {
  .tab-indicator {
    animation-name: reme-fade-in;
  }
}
</style>
