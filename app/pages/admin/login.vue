<script setup lang="ts">
import { AlertTriangle, Eye, EyeOff } from '@lucide/vue'
import { z } from 'zod'
import { backdropPath } from '~~/shared/constants/campaign-art'
import RemeMark from '~/components/brand/RemeMark.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiInput from '~/components/ui/UiInput.vue'
import { extractApiErrorMessage, notifyStaffTabs, useStaffAuth } from '~/composables/useStaffAuth'

definePageMeta({ layout: false })

useSeoMeta({
  title: 'Вход в кабинет — Re’Me Clinic',
})

const route = useRoute()
const { fetchMe, user } = useStaffAuth()

const email = ref('')
const password = ref('')
const emailInput = useTemplateRef('emailInput')
const passwordInput = useTemplateRef('passwordInput')
const attempted = ref(false)
const emailError = computed(() => {
  if (!attempted.value) return null
  if (!email.value.trim()) return 'Введите рабочую почту.'
  return z.email().safeParse(email.value.trim()).success ? null : 'Проверьте адрес почты.'
})
const passwordError = computed(() =>
  attempted.value && !password.value ? 'Введите пароль.' : null
)
const showPassword = ref(false)
const errorMsg = ref<string | null>(
  route.query.expired === '1'
    ? 'Сессия закончилась. Войдите снова — вернём на ту же страницу.'
    : null
)
const submitting = ref(false)

function getPostLoginPath(role: 'admin_marketer' | 'reception') {
  const next = typeof route.query.next === 'string' ? route.query.next : ''
  if (next.startsWith('/admin/') && !next.startsWith('/admin/login')) {
    if (role === 'reception' && !next.startsWith('/admin/redeem')) {
      return '/admin/redeem'
    }
    return next
  }
  return role === 'reception' ? '/admin/redeem' : '/admin/campaigns'
}

// Signed-in staff skip the form. The check runs while the page renders on the server, so a
// signed-out browser never logs the expected 401 and a signed-in one never sees the form flash.
// A client-side visit (after sign-out or a session check) reuses the state the app already has.
onMounted(() => {
  if (user.value) void navigateTo(getPostLoginPath(user.value.role))
})
if (import.meta.server) {
  const session = await fetchMe(true)
  if (session?.user) await navigateTo(getPostLoginPath(session.user.role), { redirectCode: 302 })
}

async function submitCredentials() {
  if (submitting.value) return
  attempted.value = true
  errorMsg.value = null
  if (emailError.value || passwordError.value) {
    await nextTick()
    const field = emailError.value ? emailInput : passwordInput
    field.value?.focus()
    return
  }

  submitting.value = true
  try {
    await $fetch('/api/auth/sign-in/email', {
      method: 'POST',
      body: {
        email: email.value.trim().toLowerCase(),
        password: password.value,
      },
    })

    notifyStaffTabs()
    const me = await fetchMe(true)
    if (!me?.user) {
      errorMsg.value = 'Не удалось проверить сессию. Попробуйте ещё раз.'
      return
    }

    await navigateTo(getPostLoginPath(me.user.role))
  } catch (err) {
    errorMsg.value = extractApiErrorMessage(err, 'Неверная рабочая почта или пароль.')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div
    data-surface="admin"
    class="grid min-h-dvh place-items-center bg-canvas px-4 py-6 text-ink antialiased"
  >
    <main
      class="grid w-full max-w-md overflow-hidden rounded-card border border-border bg-surface shadow-[var(--shadow-card)] md:max-w-[54rem] md:grid-cols-[0.9fr_1.1fr]"
    >
      <div
        class="relative isolate flex min-h-24 items-center overflow-hidden px-6 md:items-start md:p-10"
      >
        <img
          :src="backdropPath('arch', 'portrait')"
          alt=""
          class="absolute inset-0 -z-10 size-full object-cover object-bottom md:object-center"
        />
        <RemeMark variant="wordmark" class="h-7 w-auto md:h-9" />
      </div>
      <div class="px-5 py-6 sm:p-8 md:px-10 md:py-12">
        <form
          method="post"
          class="login-form space-y-5"
          novalidate
          @submit.prevent="submitCredentials"
        >
          <div>
            <h1 class="text-title font-semibold text-balance text-ink">Вход для сотрудников</h1>
            <p class="mt-2 text-data text-pretty text-ink-secondary">
              Используйте почту и пароль, которые выдал администратор клиники.
            </p>
          </div>

          <UiInput
            ref="emailInput"
            v-model="email"
            :error="emailError"
            type="email"
            inputmode="email"
            label="Рабочая почта"
            autocomplete="username"
            :spellcheck="false"
            placeholder="name@example.test"
            required
          />

          <UiInput
            ref="passwordInput"
            v-model="password"
            :error="passwordError"
            :type="showPassword ? 'text' : 'password'"
            label="Пароль"
            autocomplete="current-password"
            required
          >
            <template #trailing>
              <button
                type="button"
                :aria-label="showPassword ? 'Скрыть символы' : 'Показать символы'"
                class="inline-flex size-target items-center justify-center rounded-control text-ink-secondary transition-colors focus-visible:-outline-offset-4 hover:bg-surface-subtle hover:text-ink"
                @click="showPassword = !showPassword"
              >
                <EyeOff v-if="showPassword" aria-hidden="true" class="size-4" />
                <Eye v-else aria-hidden="true" class="size-4" />
              </button>
            </template>
          </UiInput>

          <div
            v-if="errorMsg"
            role="alert"
            class="flex items-start gap-2 rounded-control border border-status-danger-border bg-status-danger-bg px-3 py-2.5 text-label font-medium text-status-danger"
          >
            <AlertTriangle aria-hidden="true" class="mt-0.5 size-4 shrink-0" />
            <span>{{ errorMsg }}</span>
          </div>

          <UiButton type="submit" variant="primary" block :loading="submitting"> Войти </UiButton>
        </form>
      </div>
    </main>
  </div>
</template>

<style scoped>
.login-form :deep(.ui-field),
.login-form button[type='submit'] {
  min-height: var(--spacing-target);
}
.login-form :deep(.ui-field:has(input:autofill)) {
  background-color: var(--surface-subtle);
}
.login-form :deep(input:autofill) {
  background-clip: text;
  -webkit-text-fill-color: var(--surface-ink);
  caret-color: var(--surface-ink);
}
</style>
