import type { StaffRole } from '~~/shared/constants/domain'

interface StaffUserState {
  id: string
  name: string
  email: string
  role: StaffRole
  isActive: boolean
}

/** Better Auth answers in English; staff see these words instead. */
const AUTH_ERROR_MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: 'Неверная рабочая почта или пароль.',
  INVALID_PASSWORD: 'Неверная рабочая почта или пароль.',
  USER_NOT_FOUND: 'Неверная рабочая почта или пароль.',
  CREDENTIAL_ACCOUNT_NOT_FOUND: 'Неверная рабочая почта или пароль.',
  INVALID_EMAIL: 'Проверьте адрес рабочей почты.',
  PASSWORD_TOO_SHORT: 'Пароль слишком короткий.',
  PASSWORD_TOO_LONG: 'Пароль слишком длинный.',
  SESSION_EXPIRED: 'Сессия истекла. Войдите снова.',
  FAILED_TO_GET_SESSION: 'Сессия истекла. Войдите снова.',
}

/** An actionable message written by the client, safe to display verbatim. */
export class StaffActionError extends Error {}

const CYRILLIC = /[А-Яа-яЁё]/

// Notify other tabs on this staff origin only. Never put account or session data in storage.
const sessionChanged = 'reme_staff_changed'
export function notifyStaffTabs() {
  try {
    localStorage.setItem(sessionChanged, crypto.randomUUID())
  } catch {
    // Private browsing may block storage. The API still checks every request.
  }
}

if (import.meta.client) {
  window.addEventListener('storage', (event) => {
    if (event.key === sessionChanged && location.pathname.startsWith('/admin'))
      window.location.replace('/admin/login')
  })
}

/**
 * A staff session can end while a page stays open (expiry, sign-out in another tab, a disabled
 * account). A 401 from the staff API then reloads into the sign-in page with the way back, instead
 * of a red «войдите» message that a retry cannot fix. A full load also drops the stale state.
 */
function sendToSignInOnExpiredSession(status: number | undefined) {
  if (!import.meta.client || status !== 401) return
  const { pathname, search } = window.location
  if (!pathname.startsWith('/admin') || pathname.startsWith('/admin/login')) return
  const next = encodeURIComponent(`${pathname}${search}`)
  window.location.assign(`/admin/login?next=${next}&expired=1`)
}

/**
 * The message a staff member sees for a failed request. Server messages are Russian; anything
 * else (a library's English text, a proxy page) falls back to a known code or the given text.
 */
export function extractApiErrorMessage(
  err: unknown,
  fallback = 'Произошла ошибка. Попробуйте ещё раз.'
): string {
  const e = err as {
    statusCode?: number
    status?: number
    data?: {
      error?: { message?: string }
      data?: { error?: { message?: string } }
      message?: string
      code?: string
    }
  }
  sendToSignInOnExpiredSession(e?.statusCode ?? e?.status)
  const message = e?.data?.error?.message || e?.data?.data?.error?.message || e?.data?.message || ''
  if (message && CYRILLIC.test(message)) return message
  if (err instanceof StaffActionError) return err.message
  const byCode = e?.data?.code ? AUTH_ERROR_MESSAGES[e.data.code] : undefined
  if (byCode) return byCode
  if (e?.statusCode === 429) return 'Слишком много попыток. Повторите чуть позже.'
  return fallback
}

/** Keep useFetch's per-call key and route inference for each staff page. */
export function useStaffFetchOptions() {
  return {
    headers: import.meta.server
      ? useRequestHeaders(['cookie', 'host', 'x-forwarded-for', 'x-real-ip'])
      : undefined,
    onResponseError({ response }: { response: Response }) {
      sendToSignInOnExpiredSession(response.status)
    },
  }
}

export function useStaffAuth() {
  const config = useRuntimeConfig()
  const user = useState<StaffUserState | null>('staff-user', () => null)
  const loaded = useState<boolean>('staff-auth-loaded', () => false)
  const resolvedPublicOrigin = useState<string>('staff-public-origin', () =>
    String(config.public.appOrigin || 'http://localhost:3000').replace(/\/$/, '')
  )
  const resolvedAdminOrigin = useState<string>('staff-admin-origin', () =>
    String(config.public.adminOrigin || config.public.appOrigin || 'http://localhost:3000').replace(
      /\/$/,
      ''
    )
  )

  async function fetchMe(force = false) {
    if (loaded.value && !force && user.value) {
      return {
        user: user.value,
        publicAppOrigin: resolvedPublicOrigin.value,
        adminAppOrigin: resolvedAdminOrigin.value,
      }
    }
    try {
      const headers = import.meta.server
        ? useRequestHeaders(['cookie', 'host', 'x-forwarded-for', 'x-real-ip'])
        : undefined
      const res = await $fetch<{
        user: StaffUserState
        publicAppOrigin: string
        adminAppOrigin: string
      }>('/api/admin/me', {
        headers,
      })
      user.value = res.user
      if (res.publicAppOrigin) resolvedPublicOrigin.value = res.publicAppOrigin.replace(/\/$/, '')
      if (res.adminAppOrigin) resolvedAdminOrigin.value = res.adminAppOrigin.replace(/\/$/, '')
      loaded.value = true
      return res
    } catch {
      user.value = null
      loaded.value = true
      return null
    }
  }

  async function signOut() {
    try {
      await $fetch('/api/auth/sign-out', {
        method: 'POST',
        body: {},
      })
    } catch (err) {
      const status =
        (err as { statusCode?: number; status?: number })?.statusCode ??
        (err as { status?: number })?.status
      if (status !== 401) {
        throw err
      }
    }
    notifyStaffTabs()
    user.value = null
    loaded.value = false
    await navigateTo('/admin/login', { external: true, replace: true })
  }

  const isAdmin = computed(() => user.value?.role === 'admin_marketer')
  const isReception = computed(() => user.value?.role === 'reception')

  return {
    user,
    publicOrigin: resolvedPublicOrigin,
    adminOrigin: resolvedAdminOrigin,
    isAdmin,
    isReception,
    fetchMe,
    signOut,
  }
}
