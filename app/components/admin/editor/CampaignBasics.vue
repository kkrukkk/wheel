<script setup lang="ts">
import { ArrowRight, Smartphone } from '@lucide/vue'
import { giftMethods, giftLabels, type GiftMethod } from '~~/shared/domain/gift-delivery'
import { inviteEvent, matchEventCopy } from '~~/shared/domain/invite'
import { switchMechanic } from '~~/shared/domain/switch-mechanic'
import { CLINIC_PLACE } from '~~/shared/constants/clinic'
import { sectorSwatch, wheelColors } from '~~/shared/domain/wheel'
import { getPresetById } from '~~/shared/constants/presets'
import MechanicPicker from '../MechanicPicker.vue'
import QuizEditor from './QuizEditor.vue'
import GiftPaper from '~/components/campaign/GiftPaper.vue'
import MessengerLogo from '~/components/campaign/MessengerLogo.vue'
import MiniWheelIcon from '~/components/wheel/MiniWheelIcon.vue'
import UiDisclosureToggle from '~/components/ui/UiDisclosureToggle.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import UiSwitch from '~/components/ui/UiSwitch.vue'
import UiTextarea from '~/components/ui/UiTextarea.vue'
import type { CampaignEditorPayload } from '~~/shared/schemas/campaign'
import { updateIntField, syncNumberInput } from '~/utils/editorControls'
import { editorIssuanceEndMs, firstScreenLabel } from '~/utils/campaignPreview'
import { formatMskDateRu } from '~~/shared/domain/msk'
const draft = defineModel<CampaignEditorPayload>({ required: true })
const withBots = computed(() => draft.value.appearance.giftMethod !== 'phone')
type Appearance = CampaignEditorPayload['appearance']
// Messengers always open with the draw. Keep the phone path's own first step and comparison,
// so switching back restores them instead of silently changing the guest's first screen.
const phoneLayouts = new WeakMap<Appearance, Pick<Appearance, 'pageLayout' | 'compareLayouts'>>()
function setMethod(method: GiftMethod) {
  const appearance = draft.value.appearance
  if (appearance.giftMethod === method) return
  if (appearance.giftMethod === 'phone') {
    const { pageLayout, compareLayouts } = appearance
    phoneLayouts.set(appearance, { pageLayout, compareLayouts })
  }
  appearance.giftMethod = method
  if (method === 'phone') {
    if (!quiz.value) Object.assign(appearance, phoneLayouts.get(appearance))
    return
  }
  appearance.pageLayout = 'spin_first'
  appearance.compareLayouts = false
}
const implicitEnd = computed(() =>
  draft.value.endsAtDate ? null : editorIssuanceEndMs(draft.value)
)
const campaignAdvancedOpen = defineModel<boolean>('expanded', { required: true })
const openQuestion = defineModel<number | null>('question', { required: true })
defineProps<{
  published: boolean
  fieldError: (target: string, sectorIndex?: number) => string | null
}>()
const wheel = computed(() => draft.value.appearance.mechanic === 'wheel')
const invite = computed(() => draft.value.appearance.mechanic === 'invite')
const quiz = computed(() => draft.value.appearance.mechanic === 'quiz')
const event = computed(() => inviteEvent(draft.value.appearance))
// Switching the event off by mistake must not cost its date and place.
const lastEvent = shallowRef<Appearance['event']>(null)
function setEvent(on: boolean) {
  const { appearance } = draft.value
  if (!on) lastEvent.value = appearance.event
  appearance.event = on
    ? (lastEvent.value ?? { date: '', time: '19:00', place: CLINIC_PLACE })
    : null
  matchEventCopy(draft.value)
}
const layouts = ['form_first', 'spin_first'] as const
const swatches = computed(() => {
  const colors = draft.value.sectors.filter((s) => s.status === 'ACTIVE').map(sectorSwatch)
  return colors.length ? colors : wheelColors(getPresetById(draft.value.themePreset).wheel, 6)
})
</script>
<template>
  <div class="space-y-5">
    <UiInput
      v-model="draft.name"
      data-field="name"
      label="Название акции (для сотрудников)"
      :maxlength="120"
      :error="fieldError('name')"
      required
    />

    <MechanicPicker
      :model-value="draft.appearance.mechanic"
      @update:model-value="switchMechanic(draft, $event)"
    />
    <section v-if="invite" class="space-y-3" aria-label="Приглашение">
      <p class="text-label text-pretty text-ink-secondary">
        Гость сразу видит подарок, оставляет номер и получает билет. Без розыгрыша.
      </p>
      <UiSwitch
        :model-value="!!event"
        label="Это мероприятие"
        description="На билете будут дата, время и место, а вместо записи кнопка «В календарь»."
        @update:model-value="setEvent"
      />
      <template v-if="event">
        <div class="grid grid-cols-2 gap-3">
          <UiInput
            v-model="event.date"
            data-field="appearance.event.date"
            type="date"
            label="Дата"
            :error="fieldError('appearance.event.date')"
          />
          <UiInput
            v-model="event.time"
            data-field="appearance.event.time"
            type="time"
            label="Начало (МСК)"
            :error="fieldError('appearance.event.time')"
          />
        </div>
        <UiInput
          v-model="event.place"
          data-field="appearance.event.place"
          label="Место"
          :maxlength="160"
          :error="fieldError('appearance.event.place')"
        />
      </template>
    </section>
    <section v-else class="space-y-3" aria-labelledby="participation-path">
      <h3 id="participation-path" class="sr-only">Участие</h3>
      <fieldset data-field="appearance.giftMethod" class="min-w-0">
        <legend class="mb-1.5 text-label font-medium text-ink-secondary">
          Как получить подарок
        </legend>
        <div class="ui-segmented @container/method grid grid-cols-2">
          <button
            v-for="method in giftMethods"
            :key="method"
            type="button"
            class="gap-1.5 px-1 py-2 @max-[21rem]/method:flex-col"
            :aria-pressed="draft.appearance.giftMethod === method"
            @click="setMethod(method)"
          >
            <Smartphone v-if="method === 'phone'" aria-hidden="true" class="size-5 shrink-0" />
            <span v-else class="inline-flex -space-x-0.5" aria-hidden="true">
              <MessengerLogo channel="max" class="max-h-5 max-w-5" />
              <MessengerLogo channel="telegram" class="max-h-5 max-w-5" />
            </span>
            {{ giftLabels[method] }}
          </button>
        </div>
        <p
          v-if="fieldError('appearance.giftMethod')"
          role="alert"
          class="mt-1.5 text-label text-status-danger"
        >
          {{ fieldError('appearance.giftMethod') }}
        </p>
      </fieldset>
      <template v-if="withBots">
        <p class="text-label text-pretty text-ink-secondary">
          После {{ quiz ? 'подбора' : 'розыгрыша' }} гость выбирает мессенджер и подтверждает
          согласие в чате.
        </p>
        <UiSwitch
          v-model="draft.appearance.botPhoneRequired"
          label="Запрашивать номер в боте"
          :description="
            draft.appearance.botPhoneRequired
              ? 'Бот попросит поделиться номером перед выдачей кода.'
              : 'Бот отправит код без номера. Повторное участие проверяется по аккаунту в каждом мессенджере отдельно.'
          "
        />
      </template>
      <div v-else-if="!quiz" class="@container/steps" data-field="appearance.pageLayout">
        <p class="mb-1.5 text-label font-medium text-ink-secondary">Первый шаг</p>
        <div
          class="grid grid-cols-2 gap-2 @max-[18rem]/steps:grid-cols-1"
          role="group"
          aria-label="Первый экран"
        >
          <button
            v-for="pageLayout in layouts"
            :key="pageLayout"
            type="button"
            :aria-pressed="draft.appearance.pageLayout === pageLayout"
            class="ui-thumbnail group/path gap-2 p-3 transition-colors aria-pressed:bg-surface-subtle @max-[21rem]/steps:p-2"
            @click="draft.appearance.pageLayout = pageLayout"
          >
            <span
              aria-hidden="true"
              class="flex h-9 w-fit items-center gap-2 @max-[21rem]/steps:gap-1"
              :class="{ 'flex-row-reverse': pageLayout === 'spin_first' }"
            >
              <span class="grid w-9 gap-1 @max-[21rem]/steps:w-8">
                <span class="h-2 rounded-xs border border-control-border bg-surface" />
                <span class="h-2 rounded-xs border border-control-border bg-surface" />
                <span class="h-2 rounded-full bg-accent" />
              </span>
              <ArrowRight
                class="size-4 text-ink-muted motion-safe:transition-transform motion-safe:group-hover/path:translate-x-0.5"
              />
              <span class="@container grid size-9 place-items-center @max-[21rem]/steps:size-8">
                <MiniWheelIcon
                  v-if="draft.appearance.mechanic === 'wheel'"
                  :rim="draft.appearance.rimStyle"
                  :preset-id="draft.themePreset"
                  :colors="swatches"
                  class="size-full motion-safe:transition-transform motion-safe:group-hover/path:rotate-45"
                />
                <GiftPaper
                  v-else
                  :mechanic="draft.appearance.mechanic"
                  :preset="draft.themePreset"
                  class="motion-safe:transition-transform motion-safe:group-hover/path:-rotate-6"
                />
              </span>
            </span>
            <span class="text-label font-semibold">{{
              firstScreenLabel({ pageLayout, mechanic: draft.appearance.mechanic })
            }}</span>
          </button>
        </div>
        <p class="mt-2 text-label text-pretty text-ink-secondary">
          <template v-if="draft.appearance.compareLayouts"
            >Включено сравнение 50/50. Выбор меняет только предпросмотр.</template
          >
          <template v-else-if="draft.appearance.pageLayout === 'spin_first'"
            >На смартфоне гость вводит номер после розыгрыша. На компьютере форма видна
            сразу.</template
          >
          <template v-else>Гость заполняет форму перед розыгрышем.</template>
        </p>
      </div>
      <UiSwitch
        v-if="!quiz"
        v-model="draft.appearance.allowRespin"
        label="Вторая попытка"
        description="Можно выбрать один из двух подарков в течение пяти минут с первого розыгрыша."
      />
    </section>
    <QuizEditor v-if="quiz" v-model="draft" v-model:open="openQuestion" :field-error="fieldError" />
    <section class="space-y-3 border-t border-border pt-4" aria-label="Текст первого экрана">
      <h3 class="text-body font-semibold">Текст для гостя</h3>
      <UiTextarea
        v-model="draft.appearance.headline"
        data-field="appearance.headline"
        :error="fieldError('appearance.headline')"
        :maxlength="160"
        label="Заголовок страницы"
        :rows="1"
      />

      <UiInput
        v-model="draft.appearance.ctaLabel"
        data-field="appearance.ctaLabel"
        :error="fieldError('appearance.ctaLabel')"
        :maxlength="60"
        :label="quiz ? 'Текст кнопки на картинке ссылки' : 'Текст кнопки'"
      />
    </section>
    <h3 class="border-t border-border pt-4 text-body font-semibold">Сроки · МСК</h3>
    <div class="grid grid-cols-1 gap-3 @md:grid-cols-2">
      <UiInput
        :model-value="draft.startsAtDate ?? ''"
        data-field="startsAtDate"
        type="date"
        label="Дата начала"
        :error="fieldError('startsAtDate')"
        :optional-label="draft.startsAtDate ? undefined : 'сразу'"
        @update:model-value="(v) => (draft.startsAtDate = v ? String(v) : null)"
      />
      <UiInput
        :model-value="draft.endsAtDate ?? ''"
        data-field="endsAtDate"
        type="date"
        label="Дата окончания (до 23:59)"
        :error="fieldError('endsAtDate')"
        :optional-label="
          draft.endsAtDate
            ? undefined
            : implicitEnd
              ? 'до ' + formatMskDateRu(implicitEnd)
              : 'бессрочно'
        "
        @update:model-value="(v) => (draft.endsAtDate = v ? String(v) : null)"
      />
    </div>

    <p v-if="event" class="text-label text-pretty text-ink-secondary">
      Приглашения выдаются и действуют до конца дня мероприятия.
    </p>
    <div v-else class="grid grid-cols-1 gap-3 @md:grid-cols-2">
      <UiSelect
        v-model="draft.validityMode"
        label="Срок действия сертификата"
        :options="[
          { value: 'RELATIVE_DAYS', label: 'Дней с момента получения' },
          { value: 'FIXED_DATE', label: 'До конкретной даты' },
        ]"
      />
      <UiInput
        v-if="draft.validityMode === 'FIXED_DATE'"
        :model-value="draft.validityFixedDate ?? ''"
        data-field="validityFixedDate"
        type="date"
        label="Действует до (23:59 МСК)"
        :error="fieldError('validityFixedDate')"
        @update:model-value="(v) => (draft.validityFixedDate = v ? String(v) : null)"
      />
      <UiInput
        v-else
        :model-value="String(draft.validityRelativeDays ?? 14)"
        data-field="validityRelativeDays"
        :error="fieldError('validityRelativeDays')"
        type="number"
        inputmode="numeric"
        min="1"
        max="365"
        label="Сколько дней действует"
        @update:model-value="
          (v) => updateIntField(v, 1, 365, (n) => (draft.validityRelativeDays = n))
        "
        @blur="(e) => syncNumberInput(e, draft.validityRelativeDays ?? 14)"
      />
    </div>

    <div class="space-y-3 border-t border-border pt-4">
      <p class="text-body font-semibold text-ink">Основные условия</p>
      <UiSwitch
        v-if="!invite"
        v-model="draft.isGuaranteedPrize"
        label="Гарантированный подарок каждому гостю"
        description="Требуется хотя бы один подарок без ограничения количества"
      />
      <UiSwitch v-model="draft.showCountdown" label="Показывать дату окончания акции в шапке" />
      <UiSwitch
        v-model="draft.legal.nonStackable"
        label="Не суммируется с другими акциями клиники"
      />
    </div>

    <!-- ADVANCED CAMPAIGN SETTINGS -->
    <div class="border-t border-border pt-4">
      <UiDisclosureToggle
        v-model:open="campaignAdvancedOpen"
        controls="campaign-advanced-panel"
        :label="
          invite || quiz
            ? 'Расширенные настройки (адрес ссылки и повторы)'
            : 'Расширенные настройки (адрес ссылки, повторы, сроки и сравнение)'
        "
      />

      <div
        v-if="campaignAdvancedOpen"
        id="campaign-advanced-panel"
        class="mt-3 space-y-3.5 border-l-2 border-border pl-3.5"
      >
        <UiSwitch
          v-if="!withBots && !invite && !quiz"
          v-model="draft.appearance.compareLayouts"
          label="Сравнить первые экраны 50/50"
          description="На узких экранах порядок участия выбирается случайно и сохраняется до конца сеанса."
        />
        <UiInput
          v-model="draft.slug"
          data-field="slug"
          :error="fieldError('slug')"
          :maxlength="64"
          label="Короткий адрес страницы"
          mono
          autocomplete="off"
          :spellcheck="false"
          :disabled="published"
          :hint="
            published
              ? 'Адрес сохраняется для ранее выданных сертификатов.'
              : 'Латинские буквы, цифры и дефис.'
          "
        >
          <template #prefix><span class="ps-3 pe-2">/c/</span></template>
        </UiInput>

        <div v-if="draft.validityMode === 'RELATIVE_DAYS' && !event">
          <UiInput
            :model-value="draft.redemptionHardCutoffDate ?? ''"
            data-field="redemptionHardCutoffDate"
            :error="fieldError('redemptionHardCutoffDate')"
            type="date"
            label="Крайняя дата погашения для всех сертификатов"
            optional-label="необязательно"
            @update:model-value="(v) => (draft.redemptionHardCutoffDate = v ? String(v) : null)"
          />
        </div>

        <div class="grid grid-cols-1 gap-3 @md:grid-cols-2">
          <UiSelect
            v-model="draft.cooldownMode"
            label="Повторное участие по номеру"
            :hint="
              draft.cooldownMode === 'CLINIC_COOLDOWN_DAYS'
                ? 'Не выдаём подарок здесь, если гость недавно получил его в любой акции клиники. В других акциях паузу включают отдельно.'
                : undefined
            "
            :options="[
              { value: 'INDEPENDENT', label: '1 раз в этой акции' },
              { value: 'CLINIC_COOLDOWN_DAYS', label: 'Пауза после любой акции' },
            ]"
          />
          <UiInput
            v-if="draft.cooldownMode === 'CLINIC_COOLDOWN_DAYS'"
            :model-value="String(draft.cooldownDays ?? 30)"
            data-field="cooldownDays"
            :error="fieldError('cooldownDays')"
            type="number"
            inputmode="numeric"
            min="1"
            max="365"
            label="Пауза между акциями (дней)"
            @update:model-value="(v) => updateIntField(v, 1, 365, (n) => (draft.cooldownDays = n))"
            @blur="(e) => syncNumberInput(e, draft.cooldownDays ?? 30)"
          />
        </div>

        <UiSelect
          v-model="draft.legal.transferability"
          label="Передача сертификата другому человеку"
          :options="[
            {
              value: 'PHONE_BOUND',
              label:
                withBots && !draft.appearance.botPhoneRequired
                  ? 'Только гостю, без номера — по личному коду'
                  : 'Только по номеру гостя',
            },
            { value: 'TRANSFERABLE', label: 'Можно передать другому' },
          ]"
        />

        <UiSelect
          v-if="wheel"
          v-model="draft.exhaustedSectorMode"
          label="Когда подарок закончился"
          :options="[
            { value: 'MARK_DEPLETED', label: 'Оставить с пометкой «Разобран»' },
            { value: 'AUTO_HIDE', label: 'Убрать с колеса' },
          ]"
        />
      </div>
    </div>
  </div>
</template>
