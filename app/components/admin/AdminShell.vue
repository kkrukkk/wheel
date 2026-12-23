<script setup lang="ts">
import {
  BarChart3,
  LayoutGrid,
  LogOut,
  Menu,
  PhoneCall,
  Settings,
  TicketCheck,
  Users,
  X,
} from '@lucide/vue'
import RemeMark from '~/components/brand/RemeMark.vue'
import UiButton from '~/components/ui/UiButton.vue'
import { extractApiErrorMessage, useStaffAuth } from '~/composables/useStaffAuth'
import { useToast } from '~/composables/useToast'
import { STAFF_ROLE_LABELS } from '~~/shared/constants/domain'

const props = withDefaults(
  defineProps<{
    activeSection: 'today' | 'campaigns' | 'redeem' | 'leads' | 'analytics' | 'settings'
    pageTitle?: string
    narrow?: boolean
  }>(),
  {
    pageTitle: undefined,
    narrow: false,
  }
)

const { user, isReception, signOut } = useStaffAuth()
const toast = useToast()
const route = useRoute()
const mobileMenuOpen = ref(false)
const mobileMenuButton = ref<HTMLButtonElement | null>(null)
const mobileDrawer = ref<HTMLElement | null>(null)
const mobileMenuId = useId()
const mainId = useId()

function toggleMobileMenu() {
  mobileMenuOpen.value = !mobileMenuOpen.value
  mobileMenuButton.value?.focus()
}

function closeMobileMenu() {
  if (!mobileMenuOpen.value) return
  mobileMenuOpen.value = false
  mobileMenuButton.value?.focus()
}

// Leaving the disclosure with Tab must not leave the new target under a sticky header.
function dismissOutside(event: Event) {
  if (!mobileMenuOpen.value || !(event.target instanceof Node)) return
  if (mobileDrawer.value?.contains(event.target) || mobileMenuButton.value?.contains(event.target))
    return
  mobileMenuOpen.value = false
}

onMounted(() => {
  document.addEventListener('focusin', dismissOutside)
  document.addEventListener('pointerdown', dismissOutside)
})
onBeforeUnmount(() => {
  document.removeEventListener('focusin', dismissOutside)
  document.removeEventListener('pointerdown', dismissOutside)
})
const signingOut = ref(false)

const isReceptionBlocked = computed(() => isReception.value && props.activeSection !== 'redeem')

const adminNav = [
  { key: 'today' as const, label: 'Сегодня', to: '/admin/today', icon: PhoneCall },
  { key: 'campaigns' as const, label: 'Акции', to: '/admin/campaigns', icon: LayoutGrid },
  { key: 'redeem' as const, label: 'Погашение', to: '/admin/redeem', icon: TicketCheck },
  { key: 'leads' as const, label: 'Заявки', to: '/admin/leads', icon: Users },
  { key: 'analytics' as const, label: 'Аналитика', to: '/admin/analytics', icon: BarChart3 },
  { key: 'settings' as const, label: 'Настройки', to: '/admin/settings', icon: Settings },
]

const receptionNav = [
  { key: 'redeem' as const, label: 'Погашение', to: '/admin/redeem', icon: TicketCheck },
]

const visibleNav = computed(() => (isReception.value ? receptionNav : adminNav))

// Named only in the narrow drawer, next to its sign-out; the wide header keeps a bare icon.
const currentUser = computed(() => {
  const name = user.value?.name || 'Сотрудник'
  return {
    name,
    roleLabel: isReception.value ? STAFF_ROLE_LABELS.reception : STAFF_ROLE_LABELS.admin_marketer,
  }
})

async function handleSignOut() {
  if (signingOut.value) return
  signingOut.value = true
  try {
    await signOut()
  } catch (err) {
    toast.error(
      'Не удалось выйти из кабинета',
      extractApiErrorMessage(
        err,
        'Сессия может оставаться активной. Проверьте соединение и попробуйте ещё раз.'
      )
    )
  } finally {
    signingOut.value = false
  }
}

watch(
  () => route.fullPath,
  () => {
    mobileMenuOpen.value = false
  }
)
</script>

<template>
  <div data-surface="admin" class="flex min-h-dvh flex-col bg-canvas text-ink antialiased">
    <a
      :href="`#${mainId}`"
      class="no-print sr-only z-overlay rounded-control bg-surface font-medium focus:not-sr-only focus:px-frame-gutter focus:py-3 focus:absolute focus:top-2 focus:left-4"
    >
      К содержанию
    </a>
    <!-- Unified Single-Row Clinic Portal Topbar -->
    <header
      class="no-print @container relative z-header border-b border-border bg-surface md:sticky md:top-0"
    >
      <div
        class="mx-auto flex h-15 max-w-frame items-center justify-between gap-4 px-frame-gutter md:px-frame-gutter-wide"
      >
        <div class="flex min-w-0 items-center gap-6 lg:gap-9">
          <NuxtLink
            :to="isReception ? '/admin/redeem' : '/admin/today'"
            aria-label="Кабинет Re’Me Clinic"
            class="flex min-h-11 shrink-0 items-center gap-2.5"
          >
            <RemeMark variant="wordmark" class="h-[1.375rem] w-auto text-accent" />
          </NuxtLink>

          <nav
            aria-label="Разделы портала клиники"
            class="hidden h-15 items-center gap-5 @[44rem]:flex lg:gap-6"
          >
            <NuxtLink
              v-for="item in visibleNav"
              :key="item.key"
              :to="item.to"
              :aria-current="activeSection === item.key ? 'page' : undefined"
              class="relative inline-flex h-full min-w-11 shrink-0 items-center justify-center gap-1.5 text-data font-medium transition-colors duration-[var(--duration-fast)]"
              :class="
                activeSection === item.key ? 'text-accent' : 'text-ink-secondary hover:text-ink'
              "
            >
              <span>{{ item.label }}</span>
              <span
                v-if="activeSection === item.key"
                aria-hidden="true"
                class="absolute inset-x-0 bottom-0 h-[2px] bg-accent"
              />
            </NuxtLink>
          </nav>
        </div>

        <!-- Sign out: one icon, no menu -->
        <div class="flex min-h-11 shrink-0 items-center gap-2.5">
          <div class="hidden @[44rem]:block">
            <UiButton
              variant="ghost"
              icon-only
              aria-label="Выйти"
              title="Выйти"
              :loading="signingOut"
              @click="handleSignOut"
            >
              <LogOut aria-hidden="true" class="size-4" />
            </UiButton>
          </div>

          <button
            ref="mobileMenuButton"
            type="button"
            aria-label="Меню разделов"
            :aria-expanded="mobileMenuOpen"
            :aria-controls="mobileMenuId"
            class="inline-flex size-11 items-center justify-center rounded-control border border-border bg-surface text-ink transition-colors duration-[var(--duration-fast)] hover:bg-surface-elevated @[44rem]:hidden"
            @click="toggleMobileMenu"
            @keydown.esc="closeMobileMenu"
          >
            <X v-if="mobileMenuOpen" aria-hidden="true" class="size-4" />
            <Menu v-else aria-hidden="true" class="size-4" />
          </button>
        </div>
      </div>

      <!-- Mobile Navigation Drawer -->
      <div
        v-show="mobileMenuOpen"
        :id="mobileMenuId"
        ref="mobileDrawer"
        class="max-h-[calc(100dvh-3.75rem)] overflow-y-auto overscroll-contain border-t border-border bg-surface px-frame-gutter py-3 @[44rem]:hidden"
        @keydown.esc="closeMobileMenu"
      >
        <nav aria-label="Разделы портала клиники" class="space-y-1">
          <NuxtLink
            v-for="item in visibleNav"
            :key="item.key"
            :to="item.to"
            :aria-current="activeSection === item.key ? 'page' : undefined"
            class="flex min-h-11 items-center gap-2.5 rounded-control px-3 text-body font-medium"
            :class="
              activeSection === item.key
                ? 'bg-surface-elevated text-ink'
                : 'text-ink-secondary hover:bg-canvas'
            "
            @click="closeMobileMenu"
          >
            <component :is="item.icon" aria-hidden="true" class="size-4 text-ink-muted" />
            <span>{{ item.label }}</span>
          </NuxtLink>
        </nav>

        <div class="mt-3 border-t border-border pt-3">
          <p class="px-3 text-body font-medium wrap-anywhere text-ink">{{ currentUser.name }}</p>
          <p class="px-3 text-caption text-ink-secondary">{{ currentUser.roleLabel }}</p>
          <div class="mt-2 space-y-1">
            <button
              type="button"
              :disabled="signingOut"
              class="flex min-h-11 w-full items-center gap-2.5 rounded-control px-3 text-left text-body font-medium text-ink-secondary disabled:opacity-50 hover:bg-canvas"
              @click="handleSignOut"
            >
              <LogOut aria-hidden="true" class="size-4 text-ink-muted" />
              <span>Выйти</span>
            </button>
          </div>
        </div>
      </div>
    </header>

    <!-- One frame: the page title shares the logo's left edge; work pages cap the column. -->
    <main
      :id="mainId"
      tabindex="-1"
      class="@container mx-auto w-full max-w-frame flex-1 px-frame-gutter py-5 md:px-frame-gutter-wide md:py-8"
    >
      <div
        v-if="isReceptionBlocked"
        class="max-w-md rounded-card border border-border bg-surface p-6"
      >
        <h1 class="text-section font-semibold text-ink">Раздел доступен только администратору</h1>
        <p class="mt-1.5 text-body text-ink-secondary">
          Для роли «Ресепшн» открыт рабочий экран проверки и погашения подарков.
        </p>
        <UiButton to="/admin/redeem" class="mt-4">Перейти к погашению</UiButton>
      </div>

      <div v-else :class="narrow ? 'max-w-work' : undefined">
        <div
          v-if="pageTitle || $slots.actions"
          class="mb-4 flex min-h-target md:mb-5 flex-wrap items-center justify-between gap-3 dense:min-h-9"
        >
          <div v-if="pageTitle" class="min-w-0">
            <h1 class="text-title font-semibold tracking-tight text-balance text-ink">
              {{ pageTitle }}
            </h1>
          </div>
          <div v-if="$slots.actions" class="flex max-w-full flex-wrap items-center gap-2">
            <slot name="actions" />
          </div>
        </div>

        <slot />
      </div>
    </main>
  </div>
</template>
