<script setup lang="ts">
import CertificateStatus from '~/components/admin/CertificateStatus.vue'
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  LoaderCircle,
  Phone,
  Search,
  ShieldAlert,
} from '@lucide/vue'
import AdminShell from '~/components/admin/AdminShell.vue'
import RedeemCertificateCard from '~/components/admin/RedeemCertificateCard.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiCheckbox from '~/components/ui/UiCheckbox.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSkeleton from '~/components/ui/UiSkeleton.vue'
import { extractApiErrorMessage, useStaffAuth } from '~/composables/useStaffAuth'
import { useToast } from '~/composables/useToast'
import type { RedeemLookupItem, RedeemLookupResponse } from '~/utils/redeem'
import { afterVisitPath } from '~~/shared/domain/after-visit'
import { extractLookupPhoneDigits } from '~~/shared/domain/phone'
import { parseRedeemQuery } from '~~/shared/domain/redeem-lookup'
import { pluralRu, typo } from '~~/shared/domain/typography'

interface ShiftRedemptionItem {
  entitlementId: string
  leadOpaqueId: string
  code: string
  prizeNominal: string
  prizeTitle: string
  customerName: string
  campaignName: string
  redeemedAtMsk: string
  redeemedBy: string
  note: string
}

definePageMeta({
  layout: false,
  middleware: ['staff-auth'],
})

useSeoMeta({
  title: 'Проверка и погашение — Re’Me Clinic',
})

const { isAdmin, publicOrigin } = useStaffAuth()
const toast = useToast()

const searchInput = ref<InstanceType<typeof UiInput> | null>(null)
const phoneInput = ref<InstanceType<typeof UiInput> | null>(null)
const queryText = ref('')
const staticPhoneQuery = ref('')
const searching = ref(false)
const lookupError = ref<string | null>(null)
/** Only the matching lookup can expose a patient or redemption action. */
const result = ref<(RedeemLookupResponse & { phone: string }) | null>(null)
const query = computed(() => queryText.value.trim())
const shortQuery = computed(() => {
  const parsed = parseRedeemQuery(query.value)
  return !!query.value && !parsed.phoneSuffix && !parsed.codeCore
})
const phone = computed(() => staticPhoneQuery.value.trim())
const currentResult = computed(
  () => result.value?.query === query.value && result.value.phone === phone.value
)
const stale = computed(() => searching.value || !currentResult.value)

const showShiftLog = ref(false)
const shiftLogPanelId = useId()

const {
  data: shiftRes,
  pending: shiftLoading,
  error: shiftError,
  refresh: refreshShift,
} = await useFetch<{ items: ShiftRedemptionItem[] }>('/api/admin/redeem/my-shift', {
  ...useStaffFetchOptions(),
})

const shiftItems = computed(() => shiftRes.value?.items ?? [])

/** The server never returns a list of full records: one certificate, or masked candidates. */
const match = computed(() => result.value?.matches[0])
const chosenId = ref<string | null>(null)
const onlyActive = ref(false)
const candidateList = ref<HTMLElement | null>(null)
const certificateCard = ref<InstanceType<typeof RedeemCertificateCard> | null>(null)
watch(
  [query, phone],
  () => {
    chosenId.value = null
    onlyActive.value = false
  },
  { flush: 'sync' }
)
const candidates = computed(() => result.value?.candidates ?? [])
const activeCount = computed(
  () => candidates.value.filter((item) => item.status === 'ISSUED').length
)
const ambiguousIds = computed(() => new Set(result.value?.ambiguousIds))
const mixedStatuses = computed(
  () => activeCount.value > 0 && activeCount.value < candidates.value.length
)
const visibleCandidates = computed(() =>
  mixedStatuses.value && onlyActive.value
    ? candidates.value.filter((item) => item.status === 'ISSUED')
    : candidates.value
)

function candidateButtons() {
  return Array.from(
    candidateList.value?.querySelectorAll<HTMLButtonElement>('button:enabled') ?? []
  )
}

function focusLookup() {
  if (showPhonePrompt.value) phoneInput.value?.focus()
  else searchInput.value?.focus()
}

function moveInResults(event: KeyboardEvent, step: 1 | -1) {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const buttons = candidateButtons()
  if (!buttons.length) return
  event.preventDefault()
  const current = buttons.findIndex((el) => el === event.target)
  if (step === -1 && current === 0) focusLookup()
  else buttons[current + step]?.focus()
}

async function choose(id: string | null) {
  if (stale.value) return
  const previous = chosenId.value
  chosenId.value = id
  await executeLookup()
  await nextTick()
  // The user may already be typing a new query while the server rechecks this choice.
  if (stale.value || lookupError.value || document.activeElement !== document.body) return
  if (match.value) certificateCard.value?.focusHeadingIfFree()
  else {
    const buttons = candidateButtons()
    const target = buttons.find((button) => button.dataset.candidate === previous) ?? buttons[0]
    if (target) target.focus()
    else focusLookup()
  }
}
/** The shared-code prompt belongs to the code it answered, not to whatever is typed now. */
const showPhonePrompt = computed(
  () => Boolean(result.value?.requirePhoneForStaticCode) && result.value?.query === query.value
)
/** A shared code waits for the guest's phone: no list until 4 digits are typed. */
const awaitingPhone = computed(
  () => showPhonePrompt.value && extractLookupPhoneDigits(phone.value).length < 4
)
const showResults = computed(
  () =>
    result.value !== null &&
    currentResult.value &&
    !result.value.testCodeRejected &&
    !awaitingPhone.value
)
const firstLoading = computed(
  () =>
    searching.value &&
    (!currentResult.value ||
      !result.value ||
      (!match.value && candidates.value.length === 0 && !awaitingPhone.value))
)

const emptyTitle = computed(() => {
  return result.value?.requirePhoneForStaticCode
    ? `По коду «${query.value.toUpperCase()}» и телефону «${phone.value}» сертификатов нет`
    : `По запросу «${query.value}» сертификатов нет`
})
const emptyHint = computed(() =>
  result.value?.requirePhoneForStaticCode
    ? 'Уточните номер, который гость указал в акции.'
    : 'Проверьте код по буквам или найдите гостя по последним 4 цифрам телефона.'
)

let debounceTimer: ReturnType<typeof setTimeout> | undefined
let lookupRequest: AbortController | undefined

function cancelLookup() {
  clearTimeout(debounceTimer)
  lookupRequest?.abort()
  lookupRequest = undefined
}

async function executeLookup(background = false) {
  const q = query.value
  const submittedPhone = phone.value
  if (!q || (background && searching.value)) return
  cancelLookup()
  const request = new AbortController()
  lookupRequest = request
  searching.value = !background
  lookupError.value = null
  try {
    const answer = await $fetch<RedeemLookupResponse>('/api/admin/redeem/lookup', {
      method: 'POST',
      body: { q, phone: submittedPhone || undefined, candidateId: chosenId.value ?? undefined },
      signal: request.signal,
    })
    if (lookupRequest !== request) return
    if (answer.candidates?.length) chosenId.value = null
    result.value = { ...answer, phone: submittedPhone }
  } catch (error) {
    if (lookupRequest !== request || background) return
    // The last answer stays (locked as stale): the shared-code phone field keeps what was typed.
    lookupError.value = extractApiErrorMessage(error, 'Сервер не ответил.')
  } finally {
    if (lookupRequest === request) {
      lookupRequest = undefined
      searching.value = false
    }
  }
}

function scheduleLookup() {
  cancelLookup()
  lookupError.value = null
  // Exact short shared codes remain searchable with Enter or the explicit button.
  searching.value =
    !!query.value && !awaitingPhone.value && (!shortQuery.value || showPhonePrompt.value)
  if (searching.value) debounceTimer = setTimeout(() => void executeLookup(), 240)
}

watch(
  query,
  (q) => {
    staticPhoneQuery.value = ''
    if (!q) {
      cancelLookup()
      searching.value = false
      lookupError.value = null
      result.value = null
      return
    }
    scheduleLookup()
  },
  { flush: 'sync' }
)

watch(
  phone,
  () => {
    if (result.value?.requirePhoneForStaticCode) scheduleLookup()
  },
  { flush: 'sync' }
)

function clearSearch() {
  queryText.value = ''
  searchInput.value?.focus()
}

function markRedeemedLocally(
  entitlementId: string,
  done: { redeemedAtMsk?: string; redeemedBy?: string }
) {
  if (!result.value) return
  result.value = {
    ...result.value,
    matches: result.value.matches.map((m) =>
      m.entitlementId === entitlementId
        ? {
            ...m,
            status: 'REDEEMED',
            redeemedAtMsk: done.redeemedAtMsk ?? m.redeemedAtMsk,
            redeemedBy: done.redeemedBy ?? m.redeemedBy,
          }
        : m
    ),
  }
}

/** Wait for a read-back, but never longer than `ms`: a slow network must not hold the card. */
function settleWithin(work: Promise<unknown>, ms: number) {
  return Promise.race([
    work.catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, ms)),
  ])
}

async function redeemCertificate(item: RedeemLookupItem, note: string): Promise<string | null> {
  const startedFor = query.value
  const startedPhone = phone.value
  // The search changed while the request ran: the card is gone, so the outcome goes to a toast.
  const cardGone = () =>
    query.value !== startedFor ||
    phone.value !== startedPhone ||
    match.value?.entitlementId !== item.entitlementId
  try {
    const done = await $fetch<{ redeemedAtMsk?: string; redeemedBy?: string }>(
      `/api/admin/entitlements/${item.entitlementId}/redeem`,
      { method: 'POST', body: { note } }
    )
    markRedeemedLocally(item.entitlementId, done)
    if (cardGone())
      toast.success(
        item.event ? 'Приход отмечен' : 'Сертификат погашен',
        `${item.code} · ${item.customerName}`
      )
    void refreshShift()
    return null
  } catch (err) {
    const message = extractApiErrorMessage(err, 'Не удалось погасить сертификат.')
    // Re-read the status: redeemed at another desk, or here with the answer lost on the way.
    if (!cardGone()) await settleWithin(executeLookup(true), 2500)
    if (cardGone()) {
      toast.error('Проверьте статус сертификата', `${item.code} · Найдите сертификат ещё раз.`)
      return null
    }
    // Now redeemed: the status line says when and by whom, which answers it better than the error.
    if (match.value?.status === 'REDEEMED') {
      void refreshShift()
      return null
    }
    return `Погашение не подтверждено. ${message}`
  }
}

/** After a shared code the next thing to type is the phone. */
async function submitSearch() {
  if (awaitingPhone.value) return phoneInput.value?.focus()
  await executeLookup()
  await nextTick()
  if (awaitingPhone.value) phoneInput.value?.focus()
}

onMounted(() => {
  if (window.matchMedia('(pointer: fine)').matches) searchInput.value?.focus()
})

onBeforeUnmount(cancelLookup)
</script>

<template>
  <AdminShell active-section="redeem" narrow page-title="Погашение подарка">
    <!-- Search runs as you type and on Enter; the button is for touch. -->
    <form @submit.prevent="submitSearch" @keydown.down="moveInResults($event, 1)">
      <UiInput
        id="redeem-lookup-input"
        ref="searchInput"
        v-model="queryText"
        :maxlength="100"
        type="search"
        :search-icon="false"
        aria-label="Код или телефон"
        placeholder="Код или 4 цифры телефона"
        autocomplete="off"
        enterkeyhint="search"
        :spellcheck="false"
      >
        <template #prefix>
          <button
            type="submit"
            aria-label="Найти"
            :aria-busy="searching"
            class="inline-flex size-target dense:size-9 items-center justify-center text-ink-secondary hover:bg-surface-subtle hover:text-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
          >
            <LoaderCircle
              v-if="searching"
              class="size-4 motion-safe:animate-spin"
              aria-hidden="true"
            />
            <Search v-else class="size-4" aria-hidden="true" />
          </button>
        </template>
      </UiInput>

      <p v-if="!query" class="mt-2 text-label text-pretty text-ink-secondary">
        Для общего кода понадобятся последние 4 цифры телефона гостя.
      </p>
      <p
        v-else-if="shortQuery && !currentResult && !searching"
        role="status"
        class="mt-2 text-label text-pretty text-ink-secondary"
      >
        Для поиска по телефону введите последние 4 цифры. Короткий код подтвердите лупой или Enter.
      </p>

      <!-- Shared promo code (INV-3.4): the guest's phone picks their certificate. -->
      <div v-if="result && showPhonePrompt" class="mt-4 ui-panel">
        <p class="flex items-start gap-2 text-body font-semibold text-ink">
          <Phone aria-hidden="true" class="mt-1 size-4 shrink-0 text-accent" />
          <span>
            {{ typo('Код') }}
            <span class="font-mono tabular-nums wrap-anywhere">{{
              result.query.toUpperCase()
            }}</span>
            {{ typo('общий. Спросите номер телефона.') }}
          </span>
        </p>
        <UiInput
          ref="phoneInput"
          v-model="staticPhoneQuery"
          :maxlength="32"
          class="mt-3 max-w-sm"
          type="tel"
          autocomplete="off"
          label="Телефон или последние 4 цифры"
          inputmode="tel"
          enterkeyhint="search"
        />
      </div>
    </form>

    <div
      v-if="lookupError && !searching"
      role="alert"
      class="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-card border border-status-danger-border bg-status-danger-bg p-4"
    >
      <p class="min-w-0 text-body text-pretty text-status-danger">
        <span class="font-semibold">Не удалось проверить сертификат.</span> {{ lookupError }}
      </p>
      <UiButton variant="secondary" @click="executeLookup()">Повторить</UiButton>
    </div>

    <!-- INV-10.3: TEST-* codes are refused outright -->
    <div
      v-else-if="result?.testCodeRejected && !stale"
      role="alert"
      class="mt-5 flex items-start gap-3 rounded-card border border-status-danger-border bg-status-danger-bg p-4"
    >
      <ShieldAlert aria-hidden="true" class="mt-0.5 size-5 shrink-0 text-status-danger" />
      <div class="min-w-0">
        <h2 class="text-body font-semibold text-status-danger">
          Тестовый код — погашение запрещено
        </h2>
        <p class="mt-1 text-body text-pretty text-ink">
          {{ typo('Код') }}
          <strong class="font-mono wrap-anywhere">{{ result.query.toUpperCase() }}</strong>
          {{ typo('выдан в предпросмотре конструктора. По нему подарок не выдаётся.') }}
        </p>
      </div>
    </div>

    <!-- First search: the card's outline, so nothing jumps when it arrives. -->
    <div v-else-if="firstLoading" role="status" aria-label="Ищем сертификат" class="mt-5 ui-panel">
      <div class="flex items-center justify-between gap-3">
        <UiSkeleton height-class="h-6" width-class="w-40" />
        <UiSkeleton height-class="h-4" width-class="w-32" />
      </div>
      <UiSkeleton class="mt-3" height-class="h-8" width-class="w-36" />
      <UiSkeleton class="mt-2" height-class="h-4" width-class="w-3/4" />
      <UiSkeleton class="mt-4" height-class="h-4" width-class="w-1/2" />
      <UiSkeleton class="mt-2" height-class="h-4" width-class="w-40" />
      <div class="mt-4 space-y-2 border-t border-border pt-4">
        <UiSkeleton height-class="h-4" width-class="w-48" />
        <UiSkeleton height-class="h-4" width-class="w-2/3" />
        <UiSkeleton height-class="h-4" width-class="w-1/2" />
      </div>
      <UiSkeleton
        class="mt-4 sm:ms-auto"
        height-class="h-target dense:h-9"
        width-class="w-full sm:w-48"
        rounded-class="rounded-control"
      />
    </div>

    <section
      v-else-if="showResults"
      class="mt-5"
      :aria-busy="stale || undefined"
      @keydown.esc="chosenId ? choose(null) : focusLookup()"
    >
      <button
        v-if="chosenId"
        type="button"
        class="mb-2 inline-flex min-h-11 items-center gap-1.5 text-data font-medium text-accent hover:underline dense:min-h-9"
        :disabled="stale"
        @click="choose(null)"
      >
        <ArrowLeft aria-hidden="true" class="size-4" />К совпадениям
      </button>
      <div v-if="!match && !candidates.length" class="py-2">
        <h2 class="text-section font-semibold text-pretty wrap-anywhere text-ink">
          {{ emptyTitle }}
        </h2>
        <p class="mt-1 text-body text-pretty text-ink-secondary">{{ typo(emptyHint) }}</p>
        <UiButton variant="ghost" class="mt-3 -ms-3.5" @click="clearSearch">
          Очистить поиск
        </UiButton>
      </div>

      <div v-if="candidates.length" class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 class="text-body font-semibold" aria-live="polite">
            <template v-if="result?.truncated">Больше </template>
            {{ candidates.length }}
            {{ pluralRu(candidates.length, 'совпадение', 'совпадения', 'совпадений') }}
          </h2>
          <UiCheckbox v-if="mixedStatuses" v-model="onlyActive" compact :disabled="stale">
            Только действующие ({{ activeCount }})
          </UiCheckbox>
          <span
            v-else-if="!result?.truncated"
            class="text-data"
            :class="activeCount ? 'text-status-success' : 'text-ink-secondary'"
            >{{ activeCount ? 'Все действуют' : 'Нет действующих' }}</span
          >
        </div>
        <div
          v-if="ambiguousIds.size"
          class="rounded-card border border-status-warning-border bg-status-warning-bg p-3 text-data text-status-warning sm:p-4"
        >
          <p class="font-semibold">Уточните телефон или код</p>
          У нескольких подарков совпадают данные. Попросите гостя назвать ещё цифры телефона или
          полный индивидуальный код.
        </div>
        <p v-if="result?.truncated" class="text-label text-ink-secondary">
          Показаны первые {{ candidates.length }}. Введите больше цифр или код целиком.
        </p>
        <p v-else-if="!ambiguousIds.size" class="text-label text-ink-secondary">
          Сверьте с гостем подарок и последние знаки кода.
          <span class="hidden dense:inline">Стрелками ↑ и ↓ можно выбрать строку.</span>
        </p>
        <div
          ref="candidateList"
          class="ui-list divide-y divide-border"
          @keydown.down="moveInResults($event, 1)"
          @keydown.up="moveInResults($event, -1)"
        >
          <div
            class="match-grid ui-list-heading hidden px-5 py-2.5 @[48rem]:grid"
            aria-hidden="true"
          >
            <span>Подарок и код</span><span>Акция</span><span>Статус и срок · МСК</span
            ><span class="text-right">Телефон</span>
          </div>
          <button
            v-for="item in visibleCandidates"
            :key="item.entitlementId"
            :data-candidate="item.entitlementId"
            type="button"
            :disabled="stale || ambiguousIds.has(item.entitlementId)"
            class="match-grid grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3.5 text-left wrap-anywhere tabular-nums focus-visible:-outline-offset-2 enabled:hover:bg-canvas @[48rem]:px-5"
            @click="choose(item.entitlementId)"
          >
            <span>
              <span class="block font-semibold"
                >{{ item.prizeNominal }} · …{{ item.codeSuffix }}</span
              >
              <span class="mt-1 block text-label text-pretty text-ink-secondary"
                >Выдан {{ typo(item.issuedAtMsk) }}</span
              >
              <span
                v-if="ambiguousIds.has(item.entitlementId)"
                class="mt-1 block text-label text-status-warning"
                >Нужно уточнение</span
              >
            </span>
            <span
              class="@max-[48rem]:col-span-2 @max-[48rem]:text-label @max-[48rem]:text-ink-secondary"
              >{{ item.campaignName }}</span
            >
            <span
              class="flex flex-wrap items-baseline gap-x-2 @max-[48rem]:col-span-2 @[48rem]:flex-col"
            >
              <CertificateStatus :status="item.status" />
              <span class="text-label text-ink-secondary">
                {{ item.status === 'ISSUED' ? 'до' : 'Срок до' }}
                {{ item.expiresAtMsk.replace(' МСК', '') }}
              </span>
            </span>
            <span
              class="inline-flex items-center justify-end gap-1.5 whitespace-nowrap @max-[48rem]:col-start-2 @max-[48rem]:row-start-1 @max-[48rem]:self-start"
            >
              {{ item.phoneSuffix ? '••• ' + item.phoneSuffix : 'Без номера' }}
              <ChevronRight
                v-if="!ambiguousIds.has(item.entitlementId)"
                aria-hidden="true"
                class="size-4 shrink-0 text-accent"
              />
            </span>
          </button>
        </div>
      </div>
      <div v-if="match" class="space-y-3">
        <h2 class="sr-only">Найденный сертификат</h2>
        <RedeemCertificateCard
          :key="match.entitlementId"
          ref="certificateCard"
          :item="match"
          :stale="stale"
          :show-lead-link="isAdmin"
          :after-visit-url="
            result?.reviews ? publicOrigin + afterVisitPath(match.campaignSlug) : undefined
          "
          :redeem="redeemCertificate"
        />
        <UiButton
          v-if="!stale && match.status !== 'ISSUED'"
          variant="secondary"
          block
          @click="clearSearch"
        >
          Следующий гость
        </UiButton>
      </div>
    </section>

    <section class="mt-5 border-y border-border">
      <button
        type="button"
        class="ui-disclosure"
        :aria-expanded="showShiftLog"
        :aria-controls="shiftLogPanelId"
        @click="showShiftLog = !showShiftLog"
      >
        <span class="text-body font-semibold text-ink dense:text-data">
          Мои погашения за смену
          <span class="ms-1 text-data font-normal text-ink-secondary tabular-nums">{{
            shiftItems.length
          }}</span>
        </span>
        <ChevronUp
          v-if="showShiftLog"
          aria-hidden="true"
          class="size-4 shrink-0 text-ink-secondary"
        />
        <ChevronDown v-else aria-hidden="true" class="size-4 shrink-0 text-ink-secondary" />
      </button>

      <div v-if="showShiftLog" :id="shiftLogPanelId" class="pb-4">
        <div
          v-if="shiftLoading && !shiftRes"
          role="status"
          aria-label="Загружаем журнал смены"
          class="space-y-4"
        >
          <div v-for="n in 3" :key="n" class="space-y-2">
            <UiSkeleton height-class="h-4" width-class="w-3/4" />
            <UiSkeleton height-class="h-3" width-class="w-1/2" />
          </div>
        </div>
        <div
          v-else-if="shiftError"
          role="alert"
          class="flex flex-wrap items-center justify-between gap-3"
        >
          <p class="text-body text-status-danger">Журнал смены не загрузился.</p>
          <UiButton variant="secondary" @click="refreshShift()">Повторить</UiButton>
        </div>
        <p v-else-if="shiftItems.length === 0" class="text-body text-ink-secondary">
          {{ typo('За эту смену вы ещё не погашали сертификаты.') }}
        </p>
        <ul v-else class="divide-y divide-border text-body">
          <li v-for="s in shiftItems" :key="s.entitlementId" class="py-3 first:pt-0 last:pb-0">
            <p class="font-medium text-pretty wrap-anywhere text-ink">
              <span class="font-mono tabular-nums">{{ s.code }}</span> ·
              <span class="whitespace-nowrap tabular-nums">{{ s.prizeNominal }}</span> ·
              {{ s.customerName }}
            </p>
            <p class="mt-0.5 text-label text-pretty text-ink-secondary">
              <span class="tabular-nums">{{ s.redeemedAtMsk }}</span> · {{ s.campaignName
              }}<template v-if="s.note"> · {{ s.note }}</template>
            </p>
          </li>
        </ul>
      </div>
    </section>
  </AdminShell>
</template>

<style scoped>
@container (min-width: 48rem) {
  .match-grid {
    grid-template-columns: minmax(12rem, 1fr) 1.6fr minmax(9rem, 1fr) 6.5rem;
    column-gap: 1rem;
  }
}
</style>
