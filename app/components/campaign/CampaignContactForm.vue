<script setup lang="ts">
import { botLabels, guestBotChannels, type BotChannel } from '~~/shared/domain/gift-delivery'
import MessengerLogo from './MessengerLogo.vue'
import type { HeldPrize } from '~~/shared/schemas/public'
import { participationFailure } from '~/composables/useParticipation'
import { ArrowUpRight, ChevronDown, LoaderCircle } from '@lucide/vue'
import CampaignDocumentLink from './CampaignDocumentLink.vue'
import type { SpinSubmitPayload } from '~/composables/useCampaignDraw'
import type { CampaignFormFieldView, CampaignViewModel } from '~~/shared/constants/presets'
import { fullyVisible, revealInFrame } from '~/utils/fullyVisible'
import { formatPhoneInputLive, normalizePhoneToE164 } from '~~/shared/domain/phone'
import { DEFAULT_PDN_CONSENT_URL, PDN_CONSENT } from '~~/shared/constants/domain'
import { checkContactFields } from '~~/shared/domain/contact-form'
import { pluralRu, typo } from '~~/shared/domain/typography'
import { isSafeHttpUrl } from '~~/shared/domain/sqns'

const props = defineProps<{
  campaign: CampaignViewModel
  claim?: boolean
  prize?: HeldPrize | null
  checkResult?: () => Promise<boolean>
  giftLink?: (channel: BotChannel, prize: HeldPrize) => Promise<string>
  localSubmitting: boolean
  localSpinning: boolean
  /** What the button says while the gift is being drawn. */
  drawingLabel: string
  formError: string | null
  preview: boolean
}>()
const emit = defineEmits<{
  submitSpin: [payload: SpinSubmitPayload]
  testSpin: []
  clearError: []
  linkFailure: [failure: ReturnType<typeof participationFailure>]
  metric: [event: 'form_focus' | 'form_start' | 'form_error', kind?: string]
  announce: [text: string]
}>()
const QrCodeSvg = defineAsyncComponent(() => import('~/components/ui/QrCodeSvg.vue'))
const bots = computed(() => guestBotChannels(props.campaign))
// In the messenger mode the page has no phone path: the guest picks a bot.
const botMenu = computed(() => bots.value.length > 0)
const linking = ref<BotChannel | null>(null)
const hydrated = ref(false)
const link = ref<{ channel: BotChannel; url: string; opened: boolean } | null>(null)
const isLocked = computed(() => props.localSubmitting || props.localSpinning || !!linking.value)
const checking = ref(false)
const checkMessage = ref('')
async function checkChat() {
  if (!props.checkResult || checking.value) return
  checking.value = true
  const checked = await props.checkResult()
  checking.value = false
  checkMessage.value = checked
    ? 'Пока нет подтверждения. Завершите получение в чате и проверьте ещё раз.'
    : 'Проверьте подключение и повторите.'
}
watch(
  () => props.prize,
  () => {
    link.value = null
    checkMessage.value = ''
  }
)
const enabledFormFields = computed(() => props.campaign.formFields.filter((f) => f.enabled))
const participationForm = ref<HTMLFormElement | null>(null)
// On a slow connection a guest types before the scripts arrive: take the words over, not wipe them.
const waking = import.meta.client && useNuxtApp().isHydrating
const early = (field: string) =>
  (waking &&
    document.querySelector<HTMLInputElement>(`input#cmp-${props.campaign.id}-${field}`)?.value) ||
  ''
const localPhone = ref(formatPhoneInputLive(early('phone')) ?? early('phone'))
const phoneOverflow = ref('')
const contact = reactive({
  name: early('name'),
  messenger: early('messenger'),
  email: early('email'),
  visit_type: '',
})
const startedEarly = [localPhone.value, ...Object.values(contact)].some(Boolean)
// Paste and autofill can be formatted before a native input event is dispatched.
if (!startedEarly) watch([localPhone, contact], () => emit('metric', 'form_start'), { once: true })
const autocomplete: Partial<Record<CampaignFormFieldView['key'], string>> = {
  name: 'given-name',
  email: 'email',
}
const honeypotValue = ref('')
const pdnAccepted = ref(false)
watch(
  () => props.campaign.revision,
  () => {
    pdnAccepted.value = false
    phoneOverflow.value = ''
    fieldErrors.value = {}
  }
)
type FieldErrors = Record<string, string>
const fieldErrors = ref<FieldErrors>({})

const pdnUrl = computed(() =>
  props.campaign.pdnConsentUrl && isSafeHttpUrl(props.campaign.pdnConsentUrl)
    ? props.campaign.pdnConsentUrl
    : DEFAULT_PDN_CONSENT_URL
)

// Keep room for the optional hint on narrow phones, including the old visit label.
function fieldPlaceholder(field: CampaignFormFieldView) {
  if (
    field.key === 'visit_type' &&
    ['Вы уже были в Re’Me Clinic?', 'Уже были в Re’Me?'].includes(field.label)
  )
    return 'Тип визита'
  if (field.key === 'email' && field.label === 'Электронная почта') return 'Почта'
  return field.label
}

function fieldErrorId(field: string) {
  return `cmp-${props.campaign.id}-${field}-error`
}

function clearFieldError(field: string) {
  if (!(field in fieldErrors.value)) return
  fieldErrors.value = Object.fromEntries(
    Object.entries(fieldErrors.value).filter(([key]) => key !== field)
  )
}

function announce(text: string) {
  // Reset first so the same summary is announced again on a repeated submit.
  emit('announce', '')
  void nextTick(() => {
    emit('announce', text)
  })
}

function updatePhone(input: HTMLInputElement, raw: string, end: number, bulk: boolean) {
  const formatted = formatPhoneInputLive(raw)
  if (formatted === null) {
    // Never treat a prefix of an overlong pasted/autofilled number as a valid contact.
    if (bulk) {
      phoneOverflow.value =
        raw.trimStart().startsWith('+') && !raw.trimStart().startsWith('+7')
          ? 'В международном номере не больше 15 цифр. Проверьте номер.'
          : 'После +7 должно быть 10 цифр. Проверьте номер.'
      fieldErrors.value.phone = phoneOverflow.value
    }
    input.value = localPhone.value
    if (bulk) input.select()
    else input.setSelectionRange(Math.max(0, end - 1), Math.max(0, end - 1))
    return
  }
  phoneOverflow.value = ''
  localPhone.value = formatted
  // Anchor the caret to the digits after it, even when parentheses or spaces change.
  const trailing = raw.slice(end).replace(/\D/g, '').length
  if (input.value !== formatted) {
    input.value = formatted
    let at = formatted.length
    let remaining = trailing
    while (at && remaining) {
      at--
      if (/\d/.test(formatted.charAt(at))) remaining--
    }
    input.setSelectionRange(at, at)
  }
  clearFieldError('phone')
  if (props.formError) emit('clearError')
}

function insertPhoneText(input: HTMLInputElement, text: string) {
  const replaceMask = input.value === '+7' && normalizePhoneToE164(text) !== null
  const start = replaceMask ? 0 : (input.selectionStart ?? input.value.length)
  const end = replaceMask ? input.value.length : (input.selectionEnd ?? start)
  updatePhone(
    input,
    input.value.slice(0, start) + text + input.value.slice(end),
    start + text.length,
    true
  )
}
function onPhonePaste(event: ClipboardEvent) {
  const text = event.clipboardData?.getData('text')
  if (!text) return
  event.preventDefault()
  insertPhoneText(event.target as HTMLInputElement, text)
}
function beforePhoneInput(event: InputEvent) {
  // Check a complete replacement before the browser applies maxlength to formatted text.
  if (!event.cancelable || !event.data || event.data.length < 2 || event.isComposing) return
  event.preventDefault()
  insertPhoneText(event.target as HTMLInputElement, event.data)
}
function onPhoneInput(event: Event) {
  const input = event.target as HTMLInputElement
  const typed =
    event instanceof InputEvent && event.inputType === 'insertText' && event.data?.length === 1
  updatePhone(input, input.value, input.selectionEnd ?? input.value.length, !typed)
}

function validateForm(): FieldErrors {
  const errors: FieldErrors = {}
  if (phoneOverflow.value) errors.phone = phoneOverflow.value
  else if (!localPhone.value.replace(/\D/g, '').replace(/^[78]/, '')) {
    errors.phone = 'Укажите номер телефона'
  } else if (normalizePhoneToE164(localPhone.value) === null) {
    errors.phone = localPhone.value.startsWith('+7')
      ? 'После +7 должно быть 10 цифр'
      : 'Проверьте номер и код страны'
  }
  Object.assign(errors, checkContactFields(props.campaign.formFields, contact).errors)
  if (!pdnAccepted.value) {
    errors.pdn = 'Отметьте согласие, чтобы получить подарок'
  }
  return errors
}

function checkField(field: CampaignFormFieldView['key']) {
  if (props.preview || isLocked.value) return
  // A field left empty is not an error yet: only the submit asks for it.
  const value = field === 'phone' ? localPhone.value : contact[field]
  if (!value.trim()) return
  const message = validateForm()[field]
  if (message && !fieldErrors.value[field]) {
    fieldErrors.value[field] = message
    emit('metric', 'form_error', field)
  }
}

// A software keyboard can shrink the visual viewport after the initial focus scroll.
onMounted(() => {
  hydrated.value = true
  // The page reports the visit in its own mounted hook; these steps belong after it.
  if (startedEarly)
    void nextTick(() => {
      emit('metric', 'form_focus')
      emit('metric', 'form_start')
    })
  const viewport = window.visualViewport
  if (!viewport || props.preview || window.self !== window.top) return
  const keepFieldVisible = () => {
    const field = document.activeElement
    if (
      viewport.scale !== 1 ||
      !(field instanceof HTMLInputElement) ||
      field.form !== participationForm.value
    )
      return
    const hidden = field.getBoundingClientRect().bottom - viewport.offsetTop - viewport.height
    if (hidden > 0) window.scrollBy(0, hidden + 8)
  }
  viewport.addEventListener('resize', keepFieldVisible)
  onBeforeUnmount(() => viewport.removeEventListener('resize', keepFieldVisible))
})

/** Focus the first invalid control and bring it into view. */
function focusFirstInvalid(errors: FieldErrors) {
  void nextTick(async () => {
    const controls = Array.from(participationForm.value?.elements ?? [])
    const control = controls.find(
      (el): el is HTMLInputElement | HTMLSelectElement =>
        (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) &&
        Boolean(el.name) &&
        Boolean(errors[el.name])
    )
    if (!control) return
    const holder = control.closest<HTMLElement>('.campaign-field') ?? control
    // In a Tilda frame focus natively and at once, as before, so the browser does its own host
    // scrolling. The frame's own viewport says nothing (an inline block grows to its content), so
    // then ask against the host page and centre the field if it is still cut off.
    if (window.self !== window.top) {
      control.focus()
      if (!(await fullyVisible(holder))) revealInFrame(holder)
      return
    }
    const form = participationForm.value?.closest<HTMLElement>('.campaign-actions')
    const availableHeight = window.visualViewport?.height ?? window.innerHeight
    const target = props.claim && form && form.clientHeight <= availableHeight ? form : holder
    target.scrollIntoView({ block: 'nearest' })
    control.focus({ preventScroll: true })
  })
}

function focusPhone() {
  participationForm.value?.querySelector<HTMLInputElement>('input[type=tel]')?.focus()
}
async function openBot(channel: BotChannel) {
  if (isLocked.value) return
  if (props.preview) {
    emit('testSpin')
    return
  }
  if (!props.giftLink || !props.prize || honeypotValue.value) return
  const prize = props.prize
  linking.value = channel
  checkMessage.value = ''
  emit('clearError')
  // Open on the user gesture, including inside an embedded campaign. A blocked
  // popup leaves a regular link under the action, with no second reservation.
  let popup: Window | null = null
  function closePopup() {
    try {
      popup?.close()
    } catch {
      // An embedding WebView may also forbid closing its popup.
    }
  }
  try {
    try {
      popup = window.open('about:blank', '_blank')
      if (popup) popup.opener = null
    } catch {
      closePopup()
      popup = null
    }
    const url = await props.giftLink(channel, prize)
    if (!participationForm.value || props.prize !== prize || !bots.value.includes(channel)) {
      closePopup()
      return
    }
    link.value = { url, channel, opened: false }
    try {
      if (popup && !popup.closed) {
        popup.location.replace(url)
        link.value.opened = true
      }
    } catch {
      closePopup()
    }
    void props.checkResult?.()
  } catch (err) {
    closePopup()
    if (props.prize === prize) {
      emit('linkFailure', participationFailure(err))
    }
  } finally {
    linking.value = null
  }
}

function handleFormSubmit() {
  if (botMenu.value) return
  if (isLocked.value) return
  if (props.preview) {
    emit('testSpin')
    return
  }
  emit('clearError')
  const errors = validateForm()
  fieldErrors.value = errors

  const invalidCount = Object.keys(errors).length
  if (invalidCount > 0) {
    announce(`Проверьте ${invalidCount} ${pluralRu(invalidCount, 'поле', 'поля', 'полей')}`)
    emit('metric', 'form_error', Object.keys(errors)[0])
    focusFirstInvalid(errors)
    return
  }

  const enabled = (key: CampaignFormFieldView['key']) =>
    enabledFormFields.value.some((field) => field.key === key)
  emit('submitSpin', {
    phone: localPhone.value,
    name: enabled('name') ? contact.name.trim() : '',
    messenger: enabled('messenger') ? contact.messenger.trim() : '',
    email: enabled('email') ? contact.email.trim() : '',
    visitType: enabled('visit_type') ? contact.visit_type.trim() : '',
    pdnConsent: true,
    companyWebsite: honeypotValue.value,
  })
}
/** The first tap on the letter or the scratch card is curiosity, not a mistake: no errors yet. */
function startFromStage() {
  if (!props.preview && !localPhone.value && !pdnAccepted.value) focusPhone()
  else handleFormSubmit()
}
defineExpose({
  startFromStage,
  focusPhone,
  focusClaim: () =>
    botMenu.value
      ? participationForm.value?.querySelector<HTMLElement>('.campaign-bot')?.focus()
      : focusPhone(),
})
</script>
<template>
  <form
    ref="participationForm"
    method="post"
    class="grid"
    :class="{ 'campaign-claim': claim }"
    :aria-busy="isLocked"
    novalidate
    @submit.prevent="handleFormSubmit"
  >
    <!-- Hidden zero-cost anti-bot honeypot (ADR-008) -->
    <div class="sr-only" aria-hidden="true">
      <label :for="`hp-${campaign.id}`">Company website</label>
      <input
        :id="`hp-${campaign.id}`"
        v-model="honeypotValue"
        type="text"
        name="company_website"
        tabindex="-1"
        autocomplete="off"
      />
    </div>

    <div v-if="!botMenu" class="grid gap-2" @focusin.once="emit('metric', 'form_focus')">
      <div v-for="field in enabledFormFields" :key="field.id" class="campaign-field">
        <label :for="'cmp-' + campaign.id + '-' + field.key" class="sr-only">
          {{ field.label }}<span v-if="!field.required"> (по желанию)</span>
        </label>
        <input
          v-if="field.key === 'phone'"
          :id="'cmp-' + campaign.id + '-' + field.key"
          :value="localPhone"
          name="phone"
          type="tel"
          inputmode="tel"
          autocomplete="tel"
          maxlength="18"
          :disabled="isLocked"
          class="campaign-control tabular-nums"
          :required="field.required"
          :placeholder="fieldPlaceholder(field)"
          :aria-invalid="fieldErrors[field.key] ? true : undefined"
          :aria-describedby="fieldErrors[field.key] ? fieldErrorId(field.key) : undefined"
          @beforeinput="beforePhoneInput"
          @input="onPhoneInput"
          @paste="onPhonePaste"
          @blur="checkField(field.key)"
        />
        <div v-else-if="field.type === 'select'" class="campaign-select-wrap">
          <select
            :id="'cmp-' + campaign.id + '-' + field.key"
            v-model="contact[field.key]"
            :name="field.key"
            :disabled="!hydrated || isLocked"
            class="campaign-control campaign-select"
            :class="{ 'campaign-select--empty': !contact[field.key] }"
            :required="field.required"
            :aria-invalid="fieldErrors[field.key] ? true : undefined"
            :aria-describedby="fieldErrors[field.key] ? fieldErrorId(field.key) : undefined"
            @change="clearFieldError(field.key)"
            @blur="checkField(field.key)"
          >
            <option value="" :disabled="field.required">
              {{ fieldPlaceholder(field) }}
            </option>
            <option v-for="option in field.options" :key="option" :value="option">
              {{ option }}
            </option>
          </select>
          <ChevronDown class="campaign-select-chevron" aria-hidden="true" />
        </div>
        <input
          v-else
          :id="'cmp-' + campaign.id + '-' + field.key"
          v-model="contact[field.key]"
          :name="field.key"
          :type="field.type"
          :inputmode="field.key === 'email' ? 'email' : undefined"
          :autocomplete="autocomplete[field.key]"
          :maxlength="field.key === 'email' ? 160 : 120"
          :spellcheck="field.key === 'email' || field.key === 'messenger' ? false : undefined"
          :disabled="isLocked"
          class="campaign-control"
          :required="field.required"
          :placeholder="fieldPlaceholder(field)"
          :aria-invalid="fieldErrors[field.key] ? true : undefined"
          :aria-describedby="fieldErrors[field.key] ? fieldErrorId(field.key) : undefined"
          @input="clearFieldError(field.key)"
          @blur="checkField(field.key)"
        />
        <span
          v-if="!field.required && field.key !== 'phone' && !contact[field.key]"
          aria-hidden="true"
          class="campaign-optional"
          >По желанию</span
        >
        <!-- Field descriptions stay available to assistive technology without shifting the form. -->
        <div aria-live="polite" aria-atomic="true">
          <p v-if="fieldErrors[field.key]" :id="fieldErrorId(field.key)" class="sr-only">
            {{ fieldErrors[field.key] }}
          </p>
        </div>
      </div>
    </div>

    <!-- Messenger guests confirm in the selected private chat. -->
    <div v-if="!botMenu" class="campaign-field">
      <label class="campaign-consent">
        <input
          v-model="pdnAccepted"
          type="checkbox"
          :disabled="!hydrated || isLocked"
          class="campaign-checkbox"
          name="pdn"
          required
          :aria-invalid="fieldErrors.pdn ? true : undefined"
          :aria-describedby="fieldErrors.pdn ? fieldErrorId('pdn') : undefined"
          @change="clearFieldError('pdn')"
        />
        <span class="min-w-0"
          >{{ typo(PDN_CONSENT.beforeLink)
          }}<CampaignDocumentLink
            kind="pdn"
            :campaign="campaign"
            :href="pdnUrl"
            class="campaign-link"
            >{{ PDN_CONSENT.consentLink }}</CampaignDocumentLink
          ></span
        >
      </label>
      <p v-if="fieldErrors.pdn" :id="fieldErrorId('pdn')" class="sr-only">
        {{ fieldErrors.pdn }}
      </p>
    </div>

    <div v-if="botMenu" class="grid gap-2" @focusin.once="emit('metric', 'form_focus')">
      <p class="mb-1 text-body font-medium text-balance">
        {{ bots.length > 1 ? 'Куда отправить подарок?' : 'Получить подарок в чате' }}
      </p>
      <button
        v-for="channel in bots"
        :key="channel"
        type="button"
        class="campaign-cta campaign-bot"
        :data-channel="channel"
        :aria-busy="linking === channel || undefined"
        :disabled="!hydrated || isLocked"
        @click="openBot(channel)"
      >
        <MessengerLogo :channel="channel" />
        <span><span class="sr-only">Продолжить в </span>{{ botLabels[channel] }}</span>
        <LoaderCircle
          v-if="linking === channel"
          aria-hidden="true"
          class="ms-auto size-5 animate-spin"
        />
        <ArrowUpRight v-else aria-hidden="true" class="bot-arrow ms-auto size-5" />
      </button>
      <!-- A blocked popup or a closed chat: the same link once more, without a second reservation. -->
      <div
        v-if="link && bots.includes(link.channel)"
        class="grid justify-items-center text-center text-label"
      >
        <a
          class="campaign-text-link underline"
          :href="link.url"
          target="_blank"
          rel="noopener noreferrer"
        >
          Открыть {{ botLabels[link.channel] }}{{ link.opened ? ' ещё раз' : '' }}
        </a>
        <div class="chat-qr">
          <QrCodeSvg
            :seed="link.url"
            :label="'Открыть ' + botLabels[link.channel] + ' на телефоне'"
          />
        </div>
        <button
          v-if="checkResult"
          type="button"
          class="campaign-text-link"
          :disabled="checking || isLocked"
          @click="checkChat"
        >
          {{ checking ? 'Проверяем…' : 'Проверить получение' }}
        </button>
        <p role="status">{{ checkMessage }}</p>
      </div>
    </div>
    <button
      v-else
      type="submit"
      :disabled="!hydrated"
      :data-waking="!hydrated || undefined"
      :aria-disabled="isLocked || undefined"
      :aria-busy="isLocked || undefined"
      class="campaign-contact-submit campaign-cta"
    >
      <span
        v-if="localSubmitting"
        aria-hidden="true"
        class="size-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
      />
      <span>{{
        localSubmitting
          ? claim
            ? 'Сохраняем…'
            : 'Проверяем участие…'
          : localSpinning
            ? drawingLabel
            : claim && campaign.mechanic !== 'invite'
              ? 'Получить сертификат'
              : typo(campaign.ctaLabel)
      }}</span>
    </button>
    <!-- A server answer has no field to mark: it goes under the button, which stays in place. -->
    <p v-if="phoneOverflow && !botMenu" role="alert" class="campaign-error">
      {{ phoneOverflow }}
    </p>
    <p v-else-if="formError" role="alert" class="campaign-error animate-reme-message">
      {{ formError }}
    </p>
  </form>
</template>
<style scoped>
.chat-qr {
  display: none;
}
@container campaign-page (min-width: 56rem) {
  .chat-qr {
    display: block;
    width: 8rem;
    padding: 0.5rem;
    background: var(--reme-white);
  }
}
.campaign-field {
  scroll-margin-block-start: 1rem;
  position: relative;
}

.campaign-optional {
  position: absolute;
  inset-inline-end: var(--optional-end, 1rem);
  inset-block-start: 50%;
  transform: translateY(-50%);
  color: var(--cmp-field-placeholder);
  font-size: 0.75rem;
  pointer-events: none;
}
.campaign-field:has(.campaign-select) {
  --optional-end: 2.5rem;
}
.campaign-field:has(.campaign-optional) .campaign-control {
  padding-inline-end: calc(var(--optional-end, 1rem) + 5rem);
}

.campaign-control {
  width: 100%;
  min-height: var(--cmp-control-height);
  padding-inline: 1rem;
  color: var(--cmp-field-ink);
  background: var(--reme-white);
  border: 1.5px solid var(--cmp-field);
  border-radius: var(--cmp-radius);
  font-size: 16px;
  /* A long custom label stays whole for screen readers. */
  text-overflow: ellipsis;
}
@container campaign-page (min-width: 56rem) {
  .campaign-control {
    padding-inline: 1.25rem;
  }
  .campaign-field {
    --optional-end: 1.25rem;
  }
  .campaign-optional {
    font-size: var(--text-label);
  }
  .campaign-field:has(.campaign-select) {
    --optional-end: 2.75rem;
  }
}
.campaign-control:focus-visible {
  outline: 2px solid var(--surface-focus);
  outline-offset: 2px;
}
.campaign-select--empty,
.campaign-control::placeholder {
  color: var(--cmp-field-placeholder);
  opacity: 1;
}
.campaign-control[aria-invalid='true'] {
  border-color: var(--status-danger-dot);
  outline: 2px solid var(--status-danger-dot);
  outline-offset: -2px;
}

.campaign-select-wrap {
  position: relative;
}
.campaign-select {
  appearance: none;
  -webkit-appearance: none;
  background-image: none;
  padding-inline-end: 2.5rem;
  overflow: hidden;
  white-space: nowrap;
}
.campaign-select-chevron {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-end: 0.875rem;
  inline-size: 1rem;
  block-size: 1rem;
  color: var(--cmp-field-placeholder);
  transform: translateY(-50%);
  pointer-events: none;
}

.campaign-consent {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 0;
  /* The visible square lines up with the fields; the whole 48px around it is the target. */
  margin-inline-start: -0.75rem;
  padding-block: 0.125rem;
  color: var(--cmp-ink);
  font-size: var(--text-data);
  line-height: 1.35;
  cursor: pointer;
}
.campaign-checkbox {
  appearance: none;
  display: grid;
  flex: none;
  place-items: center;
  inline-size: 3rem;
  block-size: 3rem;
  color: var(--cmp-cta-ink);
  cursor: pointer;
}
.campaign-consent :deep(.campaign-link) {
  /* The padding of inline text makes the target 48px high and leaves the lines where they are. */
  padding-block: 0.9375rem;
  color: inherit;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-underline-offset: 3px;
  outline-offset: -0.5rem;
}

.campaign-checkbox::before,
.campaign-checkbox::after {
  grid-area: 1 / 1;
}
/* The same white surface and edge as an empty field. */
.campaign-checkbox::before {
  content: '';
  inline-size: 1.5rem;
  block-size: 1.5rem;
  background: var(--reme-white);
  border: 1.5px solid var(--cmp-field);
  border-radius: 0.3125rem;
  transition:
    background-color var(--duration-fast) var(--ease-out-standard),
    border-color var(--duration-fast) var(--ease-out-standard),
    transform var(--duration-base) var(--ease-out-standard);
}
.campaign-checkbox:checked::before {
  background: var(--cmp-cta);
  border-color: var(--cmp-cta);
}
.campaign-checkbox:checked::after {
  content: '';
  inline-size: 0.4375rem;
  block-size: 0.75rem;
  border: solid currentColor;
  border-width: 0 2px 2px 0;
  transform: translateY(-1.5px) rotate(45deg);
}
.campaign-checkbox[aria-invalid='true']::before {
  border: 2px solid var(--status-danger-dot);
  outline: 2px solid var(--status-danger-dot);
  outline-offset: -3px;
}
.campaign-checkbox:focus-visible {
  outline: 2px solid transparent;
  outline-offset: -2px;
}
.campaign-checkbox:focus-visible::before {
  outline: 2px solid var(--surface-focus);
  outline-offset: 2px;
}

@media (prefers-reduced-motion: no-preference) {
  /* The tick is drawn in with a small settle, the box gives a little under the finger. */
  @keyframes campaign-check-in {
    from {
      opacity: 0;
      transform: translateY(-1.5px) rotate(45deg) scale(0.4);
    }
  }
  .campaign-checkbox:checked::after {
    animation: campaign-check-in var(--duration-base) var(--ease-out-standard) both;
  }
  .campaign-checkbox:active::before {
    transform: scale(0.92);
  }
}
</style>
