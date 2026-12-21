<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    /**
     * danger-quiet: an irreversible action offered in place; the loud danger fill is for its confirmation.
     * tool: a tool on a tinted bar, filled like the segmented switch beside it.
     */
    variant?: 'primary' | 'secondary' | 'ghost' | 'tool' | 'danger' | 'danger-quiet'
    type?: 'button' | 'submit' | 'reset'
    to?: string
    href?: string
    target?: string
    rel?: string
    external?: boolean
    disabled?: boolean
    loading?: boolean
    block?: boolean
    iconOnly?: boolean
  }>(),
  {
    variant: 'primary',
    type: 'button',
    to: undefined,
    href: undefined,
    target: undefined,
    rel: undefined,
    external: false,
    disabled: false,
    loading: false,
    block: false,
    iconOnly: false,
  }
)

const isLink = computed(() => Boolean(props.to || props.href))

const variantClasses = computed(() => {
  switch (props.variant) {
    case 'secondary':
      return 'border border-control-border bg-surface text-ink not-disabled:hover:border-ink-muted not-disabled:hover:bg-surface-elevated'
    case 'ghost':
      return 'bg-transparent text-accent not-disabled:hover:bg-surface-elevated not-disabled:hover:text-accent-hover'
    case 'tool':
      return 'border border-transparent bg-border text-ink-secondary not-disabled:hover:text-ink'
    case 'danger':
      // Loud only where it confirms: a solid terracotta fill, never a pale tint that reads as disabled.
      return 'border border-transparent bg-status-danger text-status-danger-ink not-disabled:hover:bg-status-danger-strong'
    case 'danger-quiet':
      return 'bg-transparent text-status-danger not-disabled:hover:bg-status-danger-bg'
    default:
      // The transparent border keeps the button's edge in forced-colors mode.
      return 'border border-transparent bg-accent text-accent-ink not-disabled:hover:bg-accent-hover'
  }
})

const sharedClasses = computed(() => [
  'relative inline-flex max-w-full shrink-0 items-center justify-center rounded-control font-medium transition-[background-color,border-color,color,opacity,transform,box-shadow] duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
  variantClasses.value,
  props.iconOnly
    ? 'size-target p-0 dense:size-9'
    : 'min-h-target px-3 text-data dense:min-h-9 dense:px-3.5',
  props.block ? 'w-full' : '',
  'not-disabled:motion-safe:active:scale-[0.97]',
  props.variant === 'ghost' || props.variant === 'danger-quiet'
    ? 'disabled:bg-transparent'
    : 'disabled:border-border disabled:bg-control-disabled',
])

/**
 * A loading button stays enabled so it keeps keyboard focus (a disabled one drops focus to
 * <body>), and it ignores presses until the work is done.
 */
function blockWhileLoading(event: MouseEvent) {
  if (!props.loading) return
  event.preventDefault()
  event.stopImmediatePropagation()
}
</script>

<template>
  <NuxtLink
    v-if="isLink && !disabled && !loading"
    :to="to || href"
    :target="target"
    :rel="rel ?? (target === '_blank' ? 'noopener noreferrer' : undefined)"
    :external="external || Boolean(href)"
    :class="sharedClasses"
  >
    <span class="inline-flex min-w-0 items-center justify-center gap-2">
      <slot />
    </span>
  </NuxtLink>
  <button
    v-else
    :type="isLink ? 'button' : type"
    :disabled="disabled"
    :aria-disabled="loading || undefined"
    :aria-busy="loading || undefined"
    class="disabled:cursor-not-allowed disabled:text-control-disabled-ink aria-busy:cursor-wait aria-busy:motion-safe:active:scale-100"
    :class="sharedClasses"
    @click.capture="blockWhileLoading"
  >
    <!-- The label stays in the layout (and in the accessible name) while loading, so the width holds. -->
    <span
      class="inline-flex min-w-0 items-center justify-center gap-2 transition-opacity duration-[var(--duration-fast)]"
      :class="loading ? 'opacity-0' : ''"
    >
      <slot />
    </span>
    <span
      v-if="loading"
      aria-hidden="true"
      class="animate-reme-mark absolute inset-0 m-auto size-4"
    >
      <span
        class="block size-full animate-spin rounded-full border-2 border-current border-t-transparent"
      />
    </span>
  </button>
</template>
