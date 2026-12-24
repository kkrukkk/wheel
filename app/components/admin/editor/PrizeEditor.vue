<script setup lang="ts">
import { inviteEvent } from '~~/shared/domain/invite'
import { suits } from '~~/shared/domain/quiz'
import { AlertTriangle, ChevronLeft, ChevronRight, Plus, Trash2, Upload } from '@lucide/vue'
import { paintSectors, selectedPalette } from '~/utils/wheelPalette'
import UiDisclosureToggle from '~/components/ui/UiDisclosureToggle.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import UiSwitch from '~/components/ui/UiSwitch.vue'
import UiTextarea from '~/components/ui/UiTextarea.vue'
import { useToast } from '~/composables/useToast'
import {
  BRAND_SAFE_SWATCHES,
  formatPrizeChance,
  getPresetById,
  type PrizeType,
} from '~~/shared/constants/presets'
import { buildSqnsBookingUrl, isSafeHttpUrl } from '~~/shared/domain/sqns'
import { evaluateContrast, pickAccessibleInk } from '~~/shared/domain/wcag'
import { crampedLabels, resolveVisibleWheelSectors } from '~~/shared/domain/wheel'
import type { CampaignEditorPayload, SectorEditorInput } from '~~/shared/schemas/campaign'
import {
  sectorKey,
  toolButton,
  updateIntField,
  syncNumberInput,
  uploadButton,
} from '~/utils/editorControls'
import { sectorMediaFields, type MediaControls } from '~/utils/editorMedia'
const draft = defineModel<CampaignEditorPayload>({ required: true })
const wheel = computed(() => draft.value.appearance.mechanic === 'wheel')
const invite = computed(() => draft.value.appearance.mechanic === 'invite')
const quiz = computed(() => draft.value.appearance.mechanic === 'quiz')
/** The answers that lead to a gift, in the order of the questions. */
const answersFor = (gift: SectorEditorInput) =>
  draft.value.appearance.quiz.flatMap((question) =>
    question.answers.filter((answer) => suits(gift, answer.id)).map((answer) => answer.label)
  )
const event = computed(() => inviteEvent(draft.value.appearance))
const sectorAdvancedOpen = defineModel<boolean>('expanded', { required: true })
const editingSectorId = defineModel<string | null>('selected', { required: true })
const simulateDepleted = defineModel<boolean>('depleted', { required: true })
const toast = useToast()
const activeSectors = computed(() => draft.value.sectors.filter((s) => s.status !== 'ARCHIVED'))
const props = defineProps<
  { fieldError: (target: string, sectorIndex?: number) => string | null } & MediaControls & {
      editingSectorIndex: number
      jumping: () => boolean
    }
>()
const visibleSectors = computed(() =>
  resolveVisibleWheelSectors(
    activeSectors.value.map((s) => ({
      id: sectorKey(s),
      shortLabel: s.shortLabel,
      shortSublabel: s.shortSublabel,
      fullTitle: s.fullTitle,
      colorHex: s.colorHex,
      weight: s.weight,
      stockCap: s.stockCap,
      issuedCount: s.issuedCount ?? 0,
      status: s.status,
    })),
    draft.value.exhaustedSectorMode
  )
)

const probMap = computed(() => {
  const m = new Map<string, number>()
  visibleSectors.value.forEach((s) => m.set(s.id, s.probabilityPct))
  return m
})

/** An invitation has one gift: its settings open at once, there is no list to choose from. */
const single = computed(() => invite.value && activeSectors.value.length === 1)
watch(
  [single, editingSectorId],
  () => {
    if (single.value && !editingSectorId.value)
      editingSectorId.value = sectorKey(activeSectors.value[0]!)
  },
  { immediate: true }
)
function keepOnly(kept: SectorEditorInput) {
  draft.value.sectors = draft.value.sectors.filter((sector) => {
    if (sector === kept || sector.status === 'ARCHIVED') return true
    sector.status = 'ARCHIVED'
    // What nobody has received leaves no trace; the rest stays in the ledger.
    return !!sector.issuedCount
  })
  editingSectorId.value = sectorKey(kept)
}

const unlimitedCount = computed(() => activeSectors.value.filter((s) => s.stockCap === null).length)

const editingActiveSectorIndex = computed(() =>
  editingSectorId.value
    ? activeSectors.value.findIndex((s) => sectorKey(s) === editingSectorId.value)
    : -1
)

const editingSector = computed<SectorEditorInput | null>(() =>
  props.editingSectorIndex >= 0 ? (draft.value.sectors[props.editingSectorIndex] ?? null) : null
)

function updateOptionalAmount(
  field: 'minCheckRub' | 'maxDiscountRub' | 'valuationRub',
  raw: string
) {
  const sector = editingSector.value
  if (!sector) return
  if (!raw.trim()) sector[field] = null
  else if (field === 'valuationRub') {
    const amount = Number(raw)
    if (Number.isFinite(amount))
      sector[field] = Math.min(5_000_000, Math.max(0.01, Math.round(amount * 100) / 100))
  } else updateIntField(raw, 0, 5_000_000, (n) => (sector[field] = n))
}

const stockError = computed(() => props.fieldError('sectors.stockCap', props.editingSectorIndex))

const cramped = computed(
  () =>
    wheel.value &&
    !!editingSector.value &&
    crampedLabels(activeSectors.value, draft.value.appearance.textMode).includes(
      editingSector.value
    )
)
const TONE_NAMES = ['Светлый', 'Средний', 'Тёплый', 'Глубокий']
/** The theme's own colours come first, then the neutral shades of the brand. */
const swatches = computed(() => {
  const own = getPresetById(draft.value.themePreset).wheel.map((hex, i) => ({
    hex,
    name: TONE_NAMES[i] + ' тон темы',
  }))
  return [...own, ...BRAND_SAFE_SWATCHES]
})

const editingContrast = computed(() => {
  if (!editingSector.value) return null
  const ink = pickAccessibleInk(editingSector.value.colorHex, '#1F1D1A', '#FAF8F4')
  return evaluateContrast(ink, editingSector.value.colorHex)
})

function isLastUnlimited(sectorId: string) {
  const target = activeSectors.value.find((s) => sectorKey(s) === sectorId)
  return (
    !invite.value &&
    draft.value.isGuaranteedPrize &&
    unlimitedCount.value <= 1 &&
    target?.stockCap === null
  )
}

function stepSector(delta: number) {
  const list = activeSectors.value
  if (editingActiveSectorIndex.value < 0 || list.length === 0) return
  const next = (editingActiveSectorIndex.value + delta + list.length) % list.length
  editingSectorId.value = sectorKey(list[next]!)
}

function chooseBenefit(type: PrizeType) {
  const item = editingSector.value
  if (!item || item.prizeType === type) return
  item.prizeType = type
  item.benefitKind = type === 'FREE_SERVICE_OR_GIFT' ? 'GIFT' : 'DISCOUNT'
  item.valuationRub = null
  item.maxDiscountRub = null
  item.prizeValue = type === 'FREE_SERVICE_OR_GIFT' ? item.shortLabel : ''
}
function featurePrize(on: boolean) {
  for (const sector of draft.value.sectors) sector.featured = on && sector === editingSector.value
}
/** The colours follow the number of prizes for as long as nobody has picked one by hand. */
function repaint(change: () => void) {
  const theme = draft.value.themePreset
  const active = () => draft.value.sectors.filter((sector) => sector.status === 'ACTIVE')
  const palette = selectedPalette(theme, active())
  change()
  if (palette) paintSectors(active(), palette.tones)
}
function addSector() {
  if (activeSectors.value.length >= 12) {
    toast.warning('Максимум 12 подарков', 'На телефоне лучше всего читаются 6–8 подарков.')
    return
  }
  const idx = draft.value.sectors.length
  const created: SectorEditorInput = {
    id: `sec-new-${crypto.randomUUID()}`,
    displayOrder: idx,
    status: 'ACTIVE',
    shortLabel: `Подарок ${idx + 1}`,
    shortSublabel: 'клиника',
    fullTitle: `Сертификат #${idx + 1} на процедуру Re’Me Clinic`,
    serviceLine: `на процедуру Re’Me Clinic (#${idx + 1})`,
    colorHex: getPresetById(draft.value.themePreset).wheel[3],
    prizeType: 'FIXED_DISCOUNT',
    prizeValue: '2000',
    minCheckRub: null,
    maxDiscountRub: null,
    eligibleServices: 'Процедуры клиники Re’Me',
    weight: 10,
    stockCap: null,
    issuedCount: 0,
    codeMode: 'AUTO_GENERATED',
    codePrefix: 'REME-',
    staticCode: null,
    lowStockThreshold: 5,
    resultHeadlineOverride: '',
    resultDescriptionOverride: '',
    sqnsUrlOverride: '',
  }
  repaint(() => draft.value.sectors.push(created))
  editingSectorId.value = created.id!
}

function removeOrArchiveSector(sec: SectorEditorInput) {
  const secKey = sectorKey(sec)
  if (activeSectors.value.length <= (invite.value ? 1 : 2)) {
    toast.warning(
      invite.value ? 'В приглашении нужен подарок' : 'Для акции нужно хотя бы 2 подарка'
    )
    return
  }
  if (isLastUnlimited(secKey)) {
    toast.warning(
      'Нельзя убрать последний подарок без лимита',
      'Отключите гарантию для каждого гостя или снимите лимит с другого подарка.'
    )
    return
  }
  if ((sec.issuedCount ?? 0) > 0) {
    repaint(() => {
      sec.featured = false
      sec.status = 'ARCHIVED'
    })
    editingSectorId.value = null
    toast.info('Подарок убран в архив', 'По нему уже выданы сертификаты, история сохранена.')
    return
  }
  const idx = draft.value.sectors.indexOf(sec)
  if (idx >= 0) {
    repaint(() => draft.value.sectors.splice(idx, 1))
    editingSectorId.value = null
    toast.info('Подарок удалён', 'Удаление вступит в силу после сохранения.')
  }
}

function setSectorCodeMode(mode: 'AUTO_GENERATED' | 'STATIC') {
  if (!editingSector.value) return
  editingSector.value.codeMode = mode
  if (
    mode === 'STATIC' &&
    editingSector.value.codePrefix.replace(/\s/g, '').toUpperCase().startsWith('TEST')
  ) {
    editingSector.value.codePrefix = 'REME-'
  }
}

function setSectorUnlimited() {
  if (!editingSector.value) return
  editingSector.value.stockCap = null
}

function setSectorLimited() {
  if (!editingSector.value) return
  const key = sectorKey(editingSector.value)
  if (isLastUnlimited(key)) {
    toast.warning(
      'Нужен хотя бы один подарок без лимита',
      'Пока подарок гарантирован каждому, хотя бы один остаётся без лимита.'
    )
    return
  }
  if (editingSector.value.stockCap === null) {
    editingSector.value.stockCap = Math.max(20, (editingSector.value.issuedCount ?? 0) + 10)
  }
}

// Opening a prize moves focus to the editor's heading; going back returns it to the prize's row.
const sectorHeading = ref<HTMLElement | null>(null)
watch(editingSectorId, async (next, prev) => {
  if (!import.meta.client || props.jumping() || (next && prev)) {
    return
  }
  await nextTick()
  if (next) {
    sectorHeading.value?.focus()
    return
  }
  // Only rescue focus the closed editor took with it; a Save or a dialog keeps its own.
  if (!prev || (document.activeElement && document.activeElement !== document.body)) return
  const row =
    document.querySelector<HTMLElement>(`[data-sector-row="${CSS.escape(prev)}"]`) ??
    document.querySelector<HTMLElement>('[data-sector-row]')
  row?.focus()
})

const prizeTypeOptions: Array<{ k: PrizeType; l: string }> = [
  { k: 'FIXED_DISCOUNT', l: 'Скидка ₽' },
  { k: 'PERCENT_DISCOUNT', l: 'Скидка %' },
  { k: 'FREE_SERVICE_OR_GIFT', l: 'Подарок' },
]
</script>
<template>
  <div>
    <div v-if="editingSector" class="space-y-4">
      <h2 v-if="single" class="text-body font-semibold">Подарок</h2>
      <div v-else class="flex items-center justify-between gap-2 border-b border-border pb-3">
        <button
          type="button"
          class="-ml-2 inline-flex min-h-11 items-center gap-1 rounded-control px-2 text-label font-medium text-ink-secondary transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus dense:min-h-9 hover:text-ink"
          @click="editingSectorId = null"
        >
          <ChevronLeft class="size-4" aria-hidden="true" />
          <span>Все подарки</span>
        </button>
        <div class="flex items-center gap-1">
          <h2
            ref="sectorHeading"
            tabindex="-1"
            class="mr-1 rounded-sm text-label font-medium text-ink tabular-nums focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <span class="sr-only">Подарок «{{ editingSector.shortLabel }}», </span>
            {{ editingActiveSectorIndex + 1 }} / {{ activeSectors.length }}
          </h2>
          <button
            type="button"
            aria-label="Предыдущий подарок"
            :class="toolButton"
            @click="stepSector(-1)"
          >
            <ChevronLeft class="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Следующий подарок"
            :class="toolButton"
            @click="stepSector(1)"
          >
            <ChevronRight class="size-4" aria-hidden="true" />
          </button>
          <!-- Pressable even when the prize must stay: the toast says why. -->
          <button
            type="button"
            :aria-label="
              (editingSector.issuedCount ?? 0) > 0 ? 'Убрать подарок в архив' : 'Удалить подарок'
            "
            :class="[toolButton, 'hover:bg-status-danger-bg hover:text-status-danger']"
            @click="removeOrArchiveSector(editingSector)"
          >
            <Trash2 class="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <!-- Prize Type -->
      <div>
        <span id="sector-prize-type" class="mb-1.5 block text-label font-medium text-ink-secondary">
          Вид подарка
        </span>
        <div
          class="ui-segmented grid w-full grid-cols-3"
          role="group"
          aria-labelledby="sector-prize-type"
        >
          <button
            v-for="pt in prizeTypeOptions"
            :key="pt.k"
            type="button"
            :aria-pressed="editingSector.prizeType === pt.k"
            @click="chooseBenefit(pt.k)"
          >
            {{ pt.l }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-1 gap-3 @md:grid-cols-2">
        <UiInput
          v-model="editingSector.shortLabel"
          data-field="sectors.shortLabel"
          :error="fieldError('sectors.shortLabel', editingSectorIndex)"
          :label="wheel ? 'Надпись на колесе' : 'Короткое название подарка'"
          :hint="cramped ? 'На телефоне надпись выйдет слишком мелкой. Сократите её.' : undefined"
          :maxlength="20"
        >
          <template #label-right>
            <span class="text-caption font-normal text-ink-secondary tabular-nums">
              {{ editingSector.shortLabel.length }}/20
            </span>
          </template>
        </UiInput>

        <UiInput
          v-model="editingSector.prizeValue"
          data-field="sectors.prizeValue"
          :error="fieldError('sectors.prizeValue', editingSectorIndex)"
          :inputmode="editingSector.prizeType === 'FREE_SERVICE_OR_GIFT' ? undefined : 'numeric'"
          :maxlength="160"
          :label="
            editingSector.prizeType === 'FIXED_DISCOUNT'
              ? 'Сумма скидки (₽)'
              : editingSector.prizeType === 'PERCENT_DISCOUNT'
                ? 'Размер скидки (%)'
                : 'Что получает гость'
          "
        />
      </div>

      <UiInput
        v-model="editingSector.fullTitle"
        data-field="sectors.fullTitle"
        :error="fieldError('sectors.fullTitle', editingSectorIndex)"
        :maxlength="200"
        label="Полное описание подарка"
        placeholder="Сертификат 6 000 ₽ на процедуру BELLARTI"
      />

      <div class="grid grid-cols-1 gap-3 @md:grid-cols-2">
        <UiInput
          v-model="editingSector.eligibleServices"
          data-field="sectors.eligibleServices"
          :class="{ '@md:col-span-2': editingSector.prizeType === 'PERCENT_DISCOUNT' }"
          :error="fieldError('sectors.eligibleServices', editingSectorIndex)"
          :maxlength="240"
          label="На какие услуги действует"
          placeholder="BELLARTI «Белая коза»"
        />
        <UiInput
          :model-value="editingSector.minCheckRub ?? ''"
          data-field="sectors.minCheckRub"
          :error="fieldError('sectors.minCheckRub', editingSectorIndex)"
          type="number"
          inputmode="numeric"
          label="Минимальный чек (₽)"
          :min="0"
          :max="5_000_000"
          optional-label="необязательно"
          placeholder="Без ограничения"
          step="1"
          @update:model-value="(v) => updateOptionalAmount('minCheckRub', v)"
          @blur="syncNumberInput($event, editingSector.minCheckRub)"
        />
        <UiInput
          v-if="editingSector.prizeType === 'PERCENT_DISCOUNT'"
          :model-value="editingSector.maxDiscountRub ?? ''"
          data-field="sectors.maxDiscountRub"
          :error="fieldError('sectors.maxDiscountRub', editingSectorIndex)"
          type="number"
          inputmode="numeric"
          label="Скидка до (₽)"
          :min="0"
          :max="5_000_000"
          optional-label="необязательно"
          placeholder="Без ограничения"
          step="1"
          @update:model-value="(v) => updateOptionalAmount('maxDiscountRub', v)"
          @blur="syncNumberInput($event, editingSector.maxDiscountRub)"
        />
      </div>

      <template v-if="editingSector.prizeType === 'FREE_SERVICE_OR_GIFT'">
        <UiSelect
          :model-value="editingSector.benefitKind ?? 'GIFT'"
          label="Категория для бухгалтерии"
          :options="[
            { value: 'GIFT', label: 'Безвозмездный подарок' },
            { value: 'PROMO_PRIZE', label: 'Рекламный приз' },
          ]"
          @update:model-value="
            editingSector.benefitKind = $event === 'PROMO_PRIZE' ? 'PROMO_PRIZE' : 'GIFT'
          "
        />
        <UiInput
          data-field="sectors.valuationRub"
          label="Оценочная стоимость, ₽"
          required
          type="number"
          step="0.01"
          inputmode="decimal"
          :model-value="editingSector.valuationRub ?? ''"
          :error="fieldError('sectors.valuationRub', editingSectorIndex)"
          min="0.01"
          max="5000000"
          @update:model-value="(v) => updateOptionalAmount('valuationRub', v)"
          @blur="syncNumberInput($event, editingSector.valuationRub)"
        />
        <p
          v-if="(editingSector.valuationRub ?? 0) > 4000"
          class="rounded-control border border-status-warning-border bg-status-warning-bg px-3 py-2 text-label text-status-warning"
        >
          Свыше 4 000 ₽. В выгрузке появится отметка для бухгалтерии.
        </p>
      </template>
      <UiSwitch
        v-if="wheel"
        label="Выделить на колесе"
        description="Бронзовый акцент у одного подарка. Шансы не меняются."
        :model-value="!!editingSector.featured"
        @update:model-value="featurePrize"
      />
      <div v-if="quiz">
        <p class="text-label font-medium text-ink-secondary">Подходит к ответам</p>
        <p class="mt-1 text-data text-pretty">
          {{ answersFor(editingSector).join(' · ') || 'Пока ни к одному' }}
        </p>
        <p class="mt-1 text-label text-ink-secondary">
          Отметить другие можно во вкладке «Предложение», под ответами.
        </p>
      </div>
      <!-- Keep room for the two stock modes and a seven-digit cap. -->
      <div
        class="grid grid-cols-1 gap-3"
        :class="{ '@lg:grid-cols-[minmax(0,1fr)_minmax(18rem,1fr)]': !invite && !quiz }"
      >
        <UiInput
          v-if="!invite && !quiz"
          :model-value="editingSector.weight"
          data-field="sectors.weight"
          :error="fieldError('sectors.weight', editingSectorIndex)"
          type="number"
          inputmode="numeric"
          min="1"
          max="9999"
          label="Частота (вес)"
          @update:model-value="
            (v) => updateIntField(v, 1, 9999, (n) => (editingSector!.weight = n))
          "
          @blur="(e) => syncNumberInput(e, editingSector?.weight ?? 1)"
        >
          <template #suffix>
            <span class="font-mono font-medium tabular-nums">
              {{ formatPrizeChance(probMap.get(sectorKey(editingSector)) ?? 0) }}
            </span>
          </template>
        </UiInput>

        <div data-field="sectors.stockCap">
          <span
            id="sector-stock-mode"
            class="mb-1.5 flex items-baseline justify-between gap-2 text-label font-medium text-ink-secondary"
          >
            {{ event ? 'Количество мест' : 'Количество' }}
            <span class="text-caption font-normal text-ink-muted tabular-nums">
              выдано {{ editingSector.issuedCount ?? 0 }}
            </span>
          </span>
          <div class="flex items-center gap-1.5">
            <div
              class="ui-segmented inline-flex shrink-0"
              role="group"
              aria-labelledby="sector-stock-mode"
            >
              <button
                type="button"
                :aria-pressed="editingSector.stockCap === null"
                @click="setSectorUnlimited"
              >
                Без лимита
              </button>
              <button
                type="button"
                :aria-pressed="editingSector.stockCap !== null"
                @click="setSectorLimited"
              >
                Лимит
              </button>
            </div>
            <input
              v-if="editingSector.stockCap !== null"
              :value="editingSector.stockCap"
              max="1000000"
              type="number"
              inputmode="numeric"
              :min="Math.max(1, editingSector.issuedCount ?? 0)"
              aria-label="Максимум выдач"
              :aria-invalid="stockError ? 'true' : undefined"
              :aria-describedby="stockError ? 'sector-stock-error' : undefined"
              class="ui-field h-target w-0 min-w-16 flex-1 px-2.5 tabular-nums dense:h-9"
              @input="
                updateIntField(
                  ($event.target as HTMLInputElement).value,
                  Math.max(1, editingSector.issuedCount ?? 0),
                  1_000_000,
                  (n) => (editingSector!.stockCap = n)
                )
              "
              @blur="syncNumberInput($event, editingSector.stockCap)"
            />
          </div>
          <p
            v-if="stockError"
            id="sector-stock-error"
            role="alert"
            class="animate-reme-message mt-1.5 text-label font-medium text-status-danger"
          >
            {{ stockError }}
          </p>
        </div>
      </div>

      <div v-if="wheel && !editingSector.featured">
        <div class="flex items-center justify-between">
          <span id="sector-colour" class="text-label font-medium text-ink-secondary">
            Цвет на колесе
          </span>
          <span
            v-if="editingContrast && !editingContrast.passesAA"
            class="text-label font-medium text-status-danger"
          >
            Низкий контраст
          </span>
        </div>
        <div class="mt-2 grid grid-cols-6 gap-2" role="group" aria-labelledby="sector-colour">
          <button
            v-for="sw in swatches"
            :key="sw.hex"
            type="button"
            :title="sw.name"
            :aria-label="`Цвет ${sw.name}`"
            :aria-pressed="editingSector.colorHex.toUpperCase() === sw.hex"
            class="h-11 w-full rounded-control border transition-transform duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus dense:h-8"
            :class="
              editingSector.colorHex.toUpperCase() === sw.hex
                ? 'ring-2 ring-accent ring-offset-1'
                : 'border-ink/15 hover:scale-105'
            "
            :style="{ backgroundColor: sw.hex }"
            @click="editingSector.colorHex = sw.hex"
          />
        </div>
      </div>

      <div v-if="!event" class="space-y-3 border-t border-border pt-3.5">
        <h3 class="text-body font-semibold">Запись по сертификату</h3>
        <UiInput
          v-model="editingSector.sqnsUrlOverride"
          data-field="sectors.sqnsUrlOverride"
          :error="fieldError('sectors.sqnsUrlOverride', editingSectorIndex)"
          :maxlength="500"
          type="url"
          inputmode="url"
          autocomplete="off"
          :spellcheck="false"
          label="Ссылка на процедуру в SQNS"
          optional-label="необязательно"
          hint="Если оставить пустым, используем ссылку акции. Код гость покажет при визите."
          mono
        />
        <UiInput
          v-model="editingSector.bookingLabel"
          label="Текст кнопки записи"
          placeholder="Записаться"
          hint="Например, «Записаться на BELLARTI»."
          :maxlength="60"
          data-field="sectors.bookingLabel"
          :error="fieldError('sectors.bookingLabel', editingSectorIndex)"
        />
        <UiButton
          v-if="isSafeHttpUrl(editingSector.sqnsUrlOverride)"
          :href="buildSqnsBookingUrl(editingSector.sqnsUrlOverride, draft.slug)"
          target="_blank"
          variant="secondary"
          >Проверить ссылку SQNS</UiButton
        >
      </div>

      <!-- ADVANCED SECTOR SETTINGS -->
      <div class="border-t border-border pt-3.5">
        <UiDisclosureToggle
          v-model:open="sectorAdvancedOpen"
          controls="sector-advanced-panel"
          label="Расширенные настройки подарка (промокод, подпись, изображение)"
        />
        <div
          v-if="sectorAdvancedOpen"
          id="sector-advanced-panel"
          class="mt-3 space-y-3.5 border-l-2 border-border pl-3.5"
        >
          <UiInput
            v-if="wheel"
            v-model="editingSector.shortSublabel"
            data-field="sectors.shortSublabel"
            :error="fieldError('sectors.shortSublabel', editingSectorIndex)"
            label="Вторая строка на колесе (при 2–6 подарках)"
            :maxlength="18"
            optional-label="необязательно"
            placeholder="BELLARTI"
          />

          <UiInput
            v-model="editingSector.serviceLine"
            data-field="sectors.serviceLine"
            :error="fieldError('sectors.serviceLine', editingSectorIndex)"
            :maxlength="180"
            label="Подзаголовок крупно на сертификате"
            optional-label="необязательно"
            placeholder="на процедуру BELLARTI «Белая коза»"
          />

          <div class="space-y-2 pt-1">
            <span id="sector-code-mode" class="block text-label font-medium text-ink-secondary">
              Вид промокода
            </span>
            <div
              class="ui-segmented grid grid-cols-2"
              role="group"
              aria-labelledby="sector-code-mode"
            >
              <button
                type="button"
                :aria-pressed="editingSector.codeMode === 'AUTO_GENERATED'"
                @click="setSectorCodeMode('AUTO_GENERATED')"
              >
                Уникальный
              </button>
              <button
                type="button"
                :aria-pressed="editingSector.codeMode === 'STATIC'"
                @click="setSectorCodeMode('STATIC')"
              >
                Общий
              </button>
            </div>

            <UiInput
              v-if="editingSector.codeMode === 'AUTO_GENERATED'"
              v-model="editingSector.codePrefix"
              data-field="sectors.codePrefix"
              label="Префикс кода"
              mono
              autocomplete="off"
              :spellcheck="false"
              :maxlength="16"
              hint="Каждый гость получит свой код с этим началом."
              :error="
                editingSector.codePrefix.replace(/\s/g, '').toUpperCase().startsWith('TEST')
                  ? 'Префикс TEST- зарезервирован для тестового режима.'
                  : fieldError('sectors.codePrefix', editingSectorIndex)
              "
            />
            <UiInput
              v-else
              :model-value="editingSector.staticCode ?? ''"
              data-field="sectors.staticCode"
              :error="fieldError('sectors.staticCode', editingSectorIndex)"
              :maxlength="32"
              label="Общий промокод"
              mono
              autocomplete="off"
              :spellcheck="false"
              placeholder="WELCOME15"
              hint="При проверке на ресепшн понадобится уточнить телефон гостя."
              @update:model-value="(v) => (editingSector!.staticCode = String(v).toUpperCase())"
            />
          </div>

          <UiInput
            v-model="editingSector.resultHeadlineOverride"
            data-field="sectors.resultHeadlineOverride"
            :error="fieldError('sectors.resultHeadlineOverride', editingSectorIndex)"
            :maxlength="120"
            label="Свой надзаголовок сертификата"
            optional-label="необязательно"
          />
          <UiTextarea
            v-model="editingSector.resultDescriptionOverride"
            data-field="sectors.resultDescriptionOverride"
            :error="fieldError('sectors.resultDescriptionOverride', editingSectorIndex)"
            label="Своё описание сертификата"
            :rows="2"
            :maxlength="500"
          />
          <div class="space-y-3">
            <div v-for="media in sectorMediaFields" :key="media.field" class="space-y-1">
              <p class="text-label font-medium text-ink">{{ media.label }}</p>
              <div class="flex flex-wrap items-center gap-2">
                <label :class="uploadButton">
                  <Upload class="size-4" aria-hidden="true" />
                  <span>{{ media.upload }}</span>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    class="sr-only"
                    :disabled="uploadingMedia"
                    @change="
                      handleMediaUpload($event, {
                        sector: editingSector,
                        field: media.field,
                      })
                    "
                  />
                </label>
                <UiButton
                  v-if="editingSector[media.field]"
                  variant="ghost"
                  :disabled="uploadingMedia"
                  @click="editingSector[media.field] = null"
                >
                  {{ media.remove }}
                </UiButton>
              </div>
            </div>
            <p
              v-if="uploadingMedia && uploadSection === 'sector'"
              role="status"
              class="text-label text-ink-secondary"
            >
              Загрузка изображения…
            </p>
            <p
              v-if="uploadError && uploadSection === 'sector'"
              role="alert"
              class="text-label text-status-danger"
            >
              {{ uploadError }}
            </p>
          </div>

          <UiInput
            v-if="editingSector.stockCap !== null"
            :model-value="editingSector.lowStockThreshold"
            data-field="sectors.lowStockThreshold"
            :error="fieldError('sectors.lowStockThreshold', editingSectorIndex)"
            type="number"
            inputmode="numeric"
            min="1"
            max="1000"
            label="Предупреждать об остатке при количестве ≤ (шт.)"
            @update:model-value="
              (v) => updateIntField(v, 1, 1000, (n) => (editingSector!.lowStockThreshold = n))
            "
            @blur="(e) => syncNumberInput(e, editingSector?.lowStockThreshold ?? 5)"
          />
        </div>
      </div>
    </div>

    <!-- MASTER SECTOR LIST -->
    <div v-else class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-body font-semibold">
          {{ invite ? 'Какой подарок получит гость' : 'Подарки акции' }}
        </h3>
        <UiButton v-if="!invite || !activeSectors.length" variant="secondary" @click="addSector">
          <Plus class="size-4" aria-hidden="true" />
          <span>Добавить подарок</span>
        </UiButton>
      </div>

      <template v-if="invite">
        <p v-if="activeSectors.length" class="text-label text-pretty text-ink-secondary">
          В приглашении один подарок. Остальные уйдут из акции, а выданные по ним сертификаты
          останутся в силе.
        </p>
        <ul class="ui-list divide-y divide-border">
          <li
            v-for="sec in activeSectors"
            :key="sectorKey(sec)"
            class="flex items-center justify-between gap-3 px-3 py-2.5"
          >
            <span class="min-w-0 wrap-anywhere">
              <strong class="font-semibold text-ink">{{ sec.shortLabel }}</strong>
              <span v-if="sec.shortSublabel" class="block text-label text-ink-secondary">
                {{ sec.shortSublabel }}
              </span>
            </span>
            <UiButton
              variant="secondary"
              :aria-label="`Оставить подарок ${sec.shortLabel}`"
              @click="keepOnly(sec)"
            >
              Оставить
            </UiButton>
          </li>
        </ul>
      </template>
      <template v-else>
        <p
          v-if="draft.isGuaranteedPrize && unlimitedCount < 1"
          role="alert"
          class="text-label text-status-danger"
        >
          Укажите хотя бы один подарок без лимита
        </p>
        <p class="text-label text-pretty text-ink-secondary">
          {{
            quiz
              ? 'При равном счёте гость получит тот подарок, что выше в списке. Закончился один, подберём следующий.'
              : 'Чем больше вес, тем выше шанс. Когда лимит исчерпан, шанс равен нулю.'
          }}
        </p>
        <div class="ui-list" :class="{ 'gift-list-quiz': quiz }">
          <div aria-hidden="true" class="gift-row ui-list-heading py-2.5">
            <span>Подарок</span>
            <span v-if="quiz">Ответы</span>
            <template v-else><span>Вес</span><span>Шанс</span></template>
            <span>Остаток</span>
          </div>
          <!-- The whole row opens the prize; only the weight field sits above that target. -->
          <div class="divide-y divide-border">
            <div
              v-for="sec in activeSectors"
              :key="sectorKey(sec)"
              class="gift-row relative py-3 hover:bg-canvas"
            >
              <button
                type="button"
                :data-sector-row="sectorKey(sec)"
                class="flex min-h-11 min-w-0 items-center gap-2 text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus dense:min-h-9"
                @click="editingSectorId = sectorKey(sec)"
              >
                <span v-if="sec.featured" class="sr-only">Выделенный подарок. </span>
                <span class="min-w-0 wrap-anywhere">
                  <span class="sr-only">Настроить подарок </span>
                  <strong class="font-semibold text-ink">{{ sec.shortLabel }}</strong>
                  <span v-if="sec.shortSublabel" class="mt-0.5 block text-label text-ink-secondary">
                    {{ sec.shortSublabel }}
                  </span>
                </span>
              </button>

              <span
                v-if="quiz"
                class="tabular-nums"
                :class="{ 'text-status-warning': !answersFor(sec).length }"
              >
                <span class="sr-only">Подходит к ответам: </span>{{ answersFor(sec).length }}
              </span>
              <label v-else class="relative z-10 flex min-w-0 flex-col gap-1">
                <input
                  :value="sec.weight"
                  type="number"
                  inputmode="numeric"
                  min="1"
                  max="9999"
                  :aria-label="`Вес подарка ${sec.shortLabel}`"
                  class="ui-field h-target w-full px-1 text-center tabular-nums dense:h-9"
                  @input="
                    updateIntField(
                      ($event.target as HTMLInputElement).value,
                      1,
                      9999,
                      (n) => (sec.weight = n)
                    )
                  "
                  @blur="($event.target as HTMLInputElement).value = String(sec.weight)"
                />
              </label>

              <span v-if="!quiz" class="tabular-nums">
                <span class="sr-only">Шанс </span
                >{{ formatPrizeChance(probMap.get(sectorKey(sec)) ?? 0) }}
              </span>
              <span class="min-w-0 tabular-nums">
                <span class="sr-only">Остаток </span>
                <span
                  class="flex flex-wrap items-center gap-x-1 whitespace-nowrap"
                  :class="
                    sec.stockCap === null
                      ? 'text-ink-secondary'
                      : sec.stockCap - (sec.issuedCount ?? 0) <= sec.lowStockThreshold
                        ? 'font-semibold text-status-warning'
                        : 'text-ink'
                  "
                >
                  <AlertTriangle
                    v-if="
                      sec.stockCap !== null &&
                      sec.stockCap - (sec.issuedCount ?? 0) <= sec.lowStockThreshold
                    "
                    aria-hidden="true"
                    class="size-3.5 shrink-0"
                  />
                  {{
                    sec.stockCap === null
                      ? 'Без лимита'
                      : `${Math.max(0, sec.stockCap - (sec.issuedCount ?? 0))}/${sec.stockCap}`
                  }}
                  <span
                    v-if="
                      sec.stockCap !== null &&
                      sec.stockCap - (sec.issuedCount ?? 0) <= sec.lowStockThreshold
                    "
                    class="sr-only"
                    >, осталось мало</span
                  >
                </span>
              </span>

              <ChevronRight aria-hidden="true" class="size-4 text-ink-secondary" />
            </div>
          </div>
        </div>
      </template>

      <!-- Only the wheel draws a taken prize; an envelope or a card has nothing to show. -->
      <div v-if="wheel">
        <UiSwitch v-model="simulateDepleted" label="Показать разобранный подарок в превью" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.gift-row {
  --numbers: 3.25rem 3.25rem;
  display: grid;
  grid-template-columns: minmax(0, 1fr) var(--numbers) 4.5rem 1rem;
  gap: 0.375rem;
  align-items: center;
  padding-inline: 0.625rem;
}

@container (min-width: 28rem) {
  .gift-row {
    --numbers: 4.5rem 4rem;
    grid-template-columns: minmax(0, 1fr) var(--numbers) 6.5rem 1rem;
    gap: 0.75rem;
    padding-inline: 1rem;
  }
}

@container (width < 22rem) {
  .gift-row {
    --numbers: 3rem 2.875rem;
    grid-template-columns: minmax(0, 1fr) var(--numbers) 3.75rem 1rem;
    gap: 0.25rem;
    padding-inline: 0.375rem;
    font-size: var(--text-label);
  }
}

/* «Подбор» has no weight and no chance: one number, how many answers lead to the gift. */
.gift-list-quiz .gift-row {
  --numbers: 4.5rem;
}
</style>
