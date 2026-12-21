<script setup lang="ts">
import type { Component } from 'vue'
import { Check } from '@lucide/vue'
import {
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemIndicator,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRoot,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'reka-ui'
import UiButton from '~/components/ui/UiButton.vue'

export interface MenuItem {
  id: string
  label: string
  /** Second line, e.g. a setting's current state. */
  description?: string
  icon?: Component
  /** Destructive actions; they must still confirm in a dialog that names the object. */
  tone?: 'danger'
  disabled?: boolean
  /** In-app navigation. */
  to?: string
  /** External page, opened in a new tab. */
  href?: string
  separatorBefore?: boolean
  /** Small heading shown above this item, starting a group. */
  heading?: string
  /** A choice or a switch: the menu marks it and announces its state. */
  checked?: boolean
  /** With `checked`: one of a group of exclusive choices (announced as a radio item). */
  radio?: boolean
}

withDefaults(
  defineProps<{
    items: MenuItem[]
    /** Trigger text; for an icon-only trigger it becomes the accessible name. */
    label: string
    /** Full accessible name when the visible label is short (must start with the label). */
    ariaLabel?: string
    icon?: Component
    iconOnly?: boolean
    variant?: 'secondary' | 'ghost'
    align?: 'start' | 'end'
  }>(),
  {
    ariaLabel: undefined,
    icon: undefined,
    iconOnly: false,
    variant: 'secondary',
    align: 'end',
  }
)

const emit = defineEmits<{
  select: [id: string]
}>()
const open = ref(false)
// A server-rendered trigger cannot open its portal until Vue has attached the handlers.
const ready = ref(false)
onMounted(() => {
  ready.value = true
})

const itemClass =
  'flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-[calc(var(--radius-card-token)-4px)] px-2.5 py-1.5 text-left text-body select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus dense:min-h-9 dense:text-data data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45'
</script>

<template>
  <DropdownMenuRoot v-model:open="open" :modal="false">
    <DropdownMenuTrigger as-child :disabled="!ready">
      <slot name="trigger">
        <UiButton
          :variant="variant"
          :icon-only="iconOnly"
          :aria-label="ariaLabel ?? (iconOnly ? label : undefined)"
        >
          <component :is="icon" v-if="icon" aria-hidden="true" class="size-4" />
          <span v-if="!iconOnly">{{ label }}</span>
        </UiButton>
      </slot>
    </DropdownMenuTrigger>

    <DropdownMenuPortal>
      <!-- An outside tap closes the menu without pressing a button behind it. -->
      <div
        v-if="open"
        aria-hidden="true"
        class="fixed inset-0 z-dialog"
        @mousedown.prevent
        @click="open = false"
      />
      <DropdownMenuContent
        :align="align"
        :side-offset="4"
        :collision-padding="8"
        class="reme-popover z-dialog max-h-[var(--reka-dropdown-menu-content-available-height)] min-w-48 max-w-[min(20rem,calc(100vw-1rem))] overflow-y-auto rounded-card border border-border bg-surface p-1 text-ink shadow-[var(--shadow-popover)]"
        @pointer-down-outside.prevent
      >
        <DropdownMenuLabel v-if="$slots.header" class="px-2.5 pt-2 pb-2.5">
          <slot name="header" />
        </DropdownMenuLabel>
        <DropdownMenuSeparator v-if="$slots.header" class="-mx-1 my-1 h-px bg-border" />

        <template v-for="item in items" :key="item.id">
          <DropdownMenuSeparator v-if="item.separatorBefore" class="-mx-1 my-1 h-px bg-border" />
          <DropdownMenuLabel
            v-if="item.heading"
            class="px-2.5 pt-2 pb-1 text-caption font-medium text-ink-secondary"
          >
            {{ item.heading }}
          </DropdownMenuLabel>

          <DropdownMenuCheckboxItem
            v-if="item.checked !== undefined"
            :model-value="item.checked"
            :role="item.radio ? 'menuitemradio' : 'menuitemcheckbox'"
            :disabled="item.disabled"
            :class="[itemClass, 'text-ink data-[highlighted]:bg-surface-elevated']"
            @select="emit('select', item.id)"
          >
            <span class="flex size-4 shrink-0 items-center justify-center text-accent">
              <DropdownMenuItemIndicator>
                <Check aria-hidden="true" class="size-4" />
              </DropdownMenuItemIndicator>
            </span>
            <span class="min-w-0 flex-1">
              <span class="block">{{ item.label }}</span>
              <span v-if="item.description" class="block text-caption text-ink-secondary">
                {{ item.description }}
              </span>
            </span>
          </DropdownMenuCheckboxItem>

          <DropdownMenuItem
            v-else-if="item.to || item.href"
            as-child
            :disabled="item.disabled"
            @select="emit('select', item.id)"
          >
            <NuxtLink
              :to="item.to || item.href"
              :target="item.href ? '_blank' : undefined"
              :rel="item.href ? 'noopener noreferrer' : undefined"
              :class="[itemClass, 'text-ink data-[highlighted]:bg-surface-elevated']"
            >
              <component
                :is="item.icon"
                v-if="item.icon"
                aria-hidden="true"
                class="size-4 shrink-0 text-ink-secondary"
              />
              <span class="min-w-0 flex-1">
                <span class="block">{{ item.label }}</span>
                <span v-if="item.description" class="block text-caption text-ink-secondary">
                  {{ item.description }}
                </span>
              </span>
            </NuxtLink>
          </DropdownMenuItem>

          <DropdownMenuItem
            v-else
            :disabled="item.disabled"
            :class="[
              itemClass,
              item.tone === 'danger'
                ? 'text-status-danger data-[highlighted]:bg-status-danger-bg'
                : 'text-ink data-[highlighted]:bg-surface-elevated',
            ]"
            @select="emit('select', item.id)"
          >
            <component
              :is="item.icon"
              v-if="item.icon"
              aria-hidden="true"
              class="size-4 shrink-0"
              :class="item.tone === 'danger' ? '' : 'text-ink-secondary'"
            />
            <span class="min-w-0 flex-1">
              <span class="block">{{ item.label }}</span>
              <span v-if="item.description" class="block text-caption text-ink-secondary">
                {{ item.description }}
              </span>
            </span>
          </DropdownMenuItem>
        </template>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
