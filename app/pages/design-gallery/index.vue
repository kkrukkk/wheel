<script setup lang="ts">
import PreviewStageFrame, {
  type PreviewViewport,
} from '~/components/campaign/PreviewStageFrame.vue'
import {
  Archive,
  Copy,
  ExternalLink,
  LogOut,
  MoreHorizontal,
  Pause,
  SearchX,
  SlidersHorizontal,
  Settings2,
  Square,
} from '@lucide/vue'
import CampaignCover from '~/components/admin/CampaignCover.vue'
import CertificateStatus from '~/components/admin/CertificateStatus.vue'
import MechanicPicker from '~/components/admin/MechanicPicker.vue'
import UiSkeleton from '~/components/ui/UiSkeleton.vue'
import { backdropPath, presetBackdrop } from '~~/shared/constants/campaign-art'
import UiBadge from '~/components/ui/UiBadge.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiCheckbox from '~/components/ui/UiCheckbox.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import UiDisclosureToggle from '~/components/ui/UiDisclosureToggle.vue'
import UiEmptyState from '~/components/ui/UiEmptyState.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiMenu, { type MenuItem } from '~/components/ui/UiMenu.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import UiStockGauge from '~/components/ui/UiStockGauge.vue'
import UiSwitch from '~/components/ui/UiSwitch.vue'
import { settingsTabs } from '~/utils/settingsTabs'
import UiTabs from '~/components/ui/UiTabs.vue'
import UiTextarea from '~/components/ui/UiTextarea.vue'
import { useToast } from '~/composables/useToast'
import {
  availablePresets,
  getPresetById,
  PRESET_IDS,
  type CampaignViewModel,
  type EntitlementStatus,
  type PublicScreenState,
} from '~~/shared/constants/presets'
import { mechanics, type Mechanic } from '~~/shared/domain/mechanic'
import { wheelColors } from '~~/shared/domain/wheel'

definePageMeta({ layout: false })
useSeoMeta({ title: 'Компоненты Re’Me Clinic', robots: 'noindex, nofollow' })

const dialogOpen = ref(false)
const endDialogOpen = ref(false)
const name = ref('')
const search = ref('REME-7K')
const note = ref('')
const consent = ref(false)
const alerts = ref(true)
const moreOpen = ref(false)
const tab = ref('all')
const filter = ref('archived')
const section = ref('staff')
const pane = ref('settings')
const segment = ref('week')
const eventTime = ref('19:00')
const mechanic = ref<Mechanic>('invite')
const lastMenuAction = ref('—')
const { push } = useToast()

// Density is media-driven (`dense:`), so the gallery says which scale this screen gets.
const dense = ref(false)
const compact = ref(false)
let stopDenseWatch: (() => void) | undefined
onMounted(() => {
  const query = window.matchMedia('(min-width: 64rem) and (hover: hover) and (pointer: fine)')
  dense.value = query.matches
  const update = (event: MediaQueryListEvent) => {
    dense.value = event.matches
  }
  query.addEventListener('change', update)
  const resizePreview = () => {
    compact.value = window.innerWidth < 840
    if (compact.value && viewport.value === 'desktop') {
      viewport.value = window.innerWidth <= 360 ? '360' : 'iphone'
    }
  }
  resizePreview()
  window.addEventListener('resize', resizePreview)
  stopDenseWatch = () => {
    query.removeEventListener('change', update)
    window.removeEventListener('resize', resizePreview)
  }
})
onBeforeUnmount(() => stopDenseWatch?.())

const typeScale = [
  { token: 'text-caption', spec: '12 / 16', use: 'Мета, бейджи, подсказки' },
  { token: 'text-label', spec: '13 / 18', use: 'Подписи полей и колонок' },
  { token: 'text-data', spec: '14 / 20', use: 'Таблицы, фильтры и кнопки кабинета' },
  { token: 'text-body', spec: '16 / 24', use: 'Основной текст и ввод на телефоне' },
  { token: 'text-section', spec: '18 / 26', use: 'Заголовок диалога, одиночный подзаголовок' },
  { token: 'text-title', spec: '24 / 30', use: 'Заголовок страницы' },
  { token: 'text-title-lg', spec: '30 / 36', use: 'Крупный заголовок акции' },
]

const rowMenu: MenuItem[] = [
  { id: 'open', label: 'Открыть страницу', icon: ExternalLink },
  { id: 'pause', label: 'Поставить на паузу', icon: Pause },
  { id: 'clone', label: 'Дублировать', icon: Copy },
  { id: 'archive', label: 'В архив', icon: Archive, disabled: true },
  { id: 'end', label: 'Завершить…', icon: Square, tone: 'danger', separatorBefore: true },
]

const viewMenu = computed<MenuItem[]>(() => [
  {
    id: 'wheel',
    label: 'Колесо',
    checked: screenState.value === 'wheel',
    radio: true,
    heading: 'Экран гостя',
  },
  { id: 'result', label: 'Сертификат', checked: screenState.value === 'result', radio: true },
])

function onRowMenu(id: string) {
  lastMenuAction.value = rowMenu.find((item) => item.id === id)?.label ?? id
  if (id === 'end') endDialogOpen.value = true
}
const presetId = ref<string>(PRESET_IDS[0])
const screenState = ref<PublicScreenState>('wheel')
const resultStatus = ref<EntitlementStatus>('ISSUED')
const viewport = ref<PreviewViewport>('desktop')
const sectorCount = ref('6')
const presetOptions = availablePresets().map(({ id, name }) => ({ value: id, label: name }))
const sectorOptions = ['2', '6', '8', '12'].map((count) => ({ value: count, label: count }))
const examplePrizes = [6000, 4000, 3000, 2000, 1500, 1000, 900, 800, 700, 600, 500, 300]
// Long names exercise line breaks and the smallest readable size.
const exampleServices = [
  'Консультация',
  'Биоревитализация',
  'Чистка лица',
  'Массаж 45 минут',
  'Пилинг',
  'Мезотерапия',
  'Уход Re’Me',
  'Микротоки',
  'Карбокситерапия',
  'Скидка 15%',
  'Дарсонваль',
  'Маска',
]
const labelSet = ref<'amounts' | 'services'>('amounts')

const campaign = computed<CampaignViewModel>(() => {
  const preset = getPresetById(presetId.value)
  const colors = wheelColors(preset.wheel, Number(sectorCount.value))
  return {
    id: 'gallery',
    slug: 'example',
    name: 'Пример акции',
    status: 'ACTIVE',
    startsAtLabel: '1 декабря 2026',
    countdownLabel: 'Акция до 31 декабря',
    expiresDisplay: '21 день',
    showCountdown: true,
    exhaustedMode: 'MARK_DEPLETED',
    presetId: preset.id,
    backgroundImagePath: backdropPath(presetBackdrop(preset.id).id),
    mechanic: 'wheel',
    headerStyle: 'plain',
    rimStyle: preset.rimStyle,
    pageLayout: 'form_first',
    headline: 'Подарочный сертификат на уход',
    ctaLabel: 'Крутить колесо',
    resultHeadline: 'Подарочный сертификат',
    resultDescription: '',
    sqnsBookingUrl: '#',
    showLogo: true,
    sectors: examplePrizes.slice(0, Number(sectorCount.value)).map((amount, index) => ({
      id: String(amount),
      shortLabel:
        labelSet.value === 'services'
          ? exampleServices[index]!
          : amount.toLocaleString('ru-RU') + ' ₽',
      fullTitle: 'Сертификат на уходовые процедуры',
      serviceLine: 'на уходовые процедуры',
      colorHex: colors[index]!,
      featured: index === 1,
      isDepleted: index === 2,
      probabilityPct: index === 2 ? 0 : 100 / Math.max(1, Number(sectorCount.value) - 1),
      codeMode: 'AUTO_GENERATED',
      eligibleServices: 'Уходовые процедуры',
    })),
    formFields: [
      {
        id: 'phone',
        key: 'phone',
        label: 'Телефон для сертификата',
        type: 'tel',
        enabled: true,
        required: true,
      },
    ],
  }
})
</script>

<template>
  <main data-surface="admin" class="min-h-dvh bg-canvas py-8 text-ink">
    <div class="mx-auto max-w-frame space-y-10 px-frame-gutter md:px-frame-gutter-wide">
      <header class="border-b border-border pb-5">
        <h1 class="text-title font-semibold">Компоненты Re’Me Clinic</h1>
        <p class="mt-2 max-w-2xl text-body text-ink-secondary">
          На сенсорных экранах область нажатия составляет минимум 44 px. С мышью на экранах от 1024
          px высота компактных элементов уменьшается до 36 px. На странице акции поля и кнопки не
          ниже 54 px на любом экране. Здесь действует
          <strong class="font-semibold text-ink" data-testid="density"
            >{{ dense ? 'плотная шкала, 36 px' : 'сенсорная шкала, 44 px' }}.</strong
          >
        </p>
      </header>

      <section aria-labelledby="gallery-type" class="space-y-4">
        <h2 id="gallery-type" class="text-section font-semibold">Шкала текста</h2>
        <dl class="divide-y divide-border rounded-card border border-border bg-surface">
          <div
            v-for="row in typeScale"
            :key="row.token"
            class="grid gap-1 px-4 py-3 md:grid-cols-[10rem_6rem_minmax(0,1fr)] md:items-baseline md:gap-4"
          >
            <dt class="font-mono text-caption text-ink-secondary">{{ row.token }}</dt>
            <dd class="text-caption text-ink-muted tabular-nums">{{ row.spec }}</dd>
            <dd :class="row.token" class="min-w-0 text-ink">{{ row.use }}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="gallery-actions" class="space-y-4">
        <h2 id="gallery-actions" class="text-section font-semibold">Действия</h2>
        <p class="text-body text-ink-secondary">
          На широком экране с мышью высота элементов 36 px, на сенсорном экране — 44 px. Загрузка не
          меняет ширину кнопки.
        </p>
        <div class="space-y-3 rounded-card border border-border bg-surface p-4">
          <div class="flex flex-wrap items-center gap-2">
            <UiButton @click="dialogOpen = true">Опубликовать</UiButton>
            <UiButton variant="secondary">Сохранить черновик</UiButton>
            <UiButton variant="ghost">Отмена</UiButton>
            <UiButton variant="tool">Инструмент панели</UiButton>
            <UiButton variant="danger-quiet">Удалить</UiButton>
            <UiButton variant="danger">Аннулировать</UiButton>
            <UiButton disabled>Недоступно</UiButton>
            <UiButton variant="secondary" loading>Сохранение</UiButton>
            <UiButton variant="secondary" icon-only aria-label="Настройки">
              <Settings2 aria-hidden="true" class="size-4" />
            </UiButton>
          </div>
        </div>
      </section>

      <section class="grid grid-cols-1 gap-6 md:grid-cols-2" aria-labelledby="gallery-fields">
        <div class="min-w-0 space-y-3">
          <h2 id="gallery-fields" class="text-section font-semibold">Поля</h2>
          <UiInput
            v-model="search"
            type="search"
            aria-label="Код сертификата или телефон"
            placeholder="Код или телефон"
            mono
          />
          <UiInput
            v-model="name"
            label="Название акции"
            placeholder="Например, весенние уходы"
            hint="Название видно сотрудникам клиники."
            optional-label="Необязательно"
          />
          <UiInput
            model-value="+7 900"
            type="tel"
            label="Телефон"
            error="Введите номер полностью."
          />
          <UiInput model-value="REME-7KQ2M9PX" label="Код (только чтение)" disabled mono />
          <UiInput v-model="eventTime" type="time" label="Начало (МСК)" />
          <UiSelect
            v-model="segment"
            label="Период"
            :options="[
              { value: 'week', label: 'Неделя' },
              { value: 'month', label: 'Месяц' },
            ]"
          />
          <UiSelect
            model-value=""
            label="Акция (ошибка)"
            error="Выберите акцию из списка."
            :options="[{ value: '', label: 'Не выбрана' }]"
          />
          <UiSelect
            model-value="week"
            label="Период (недоступно)"
            disabled
            :options="[{ value: 'week', label: 'Неделя' }]"
          />
          <UiTextarea
            v-model="note"
            label="Заметка администратора"
            placeholder="Например: применён на визите у косметолога"
            :rows="2"
            :maxlength="400"
          />
        </div>

        <div class="space-y-3">
          <h2 class="text-section font-semibold">Подтверждения</h2>
          <UiCheckbox v-model="consent">Подтверждение сотрудника</UiCheckbox>
          <UiCheckbox :model-value="true" disabled>Недоступный пункт</UiCheckbox>
          <UiSwitch
            v-model="alerts"
            label="Уведомления Telegram"
            description="Без персональных данных гостя."
          />
          <UiSwitch :model-value="false" label="Недоступный переключатель" disabled />
          <UiDisclosureToggle
            v-model:open="moreOpen"
            controls="gallery-disclosure-panel"
            label="Дополнительные настройки"
          />
          <p v-if="moreOpen" id="gallery-disclosure-panel" class="text-label text-ink-secondary">
            Необязательные поля раскрываются по запросу.
          </p>

          <h2 class="pt-4 text-section font-semibold">Механики</h2>
          <MechanicPicker v-model="mechanic" />
          <div class="grid grid-cols-2 gap-2">
            <CampaignCover
              v-for="item in mechanics"
              :key="item"
              :mechanic="item"
              preset-id="midnight-ruby"
              class="h-24 rounded-card"
            />
          </div>

          <h2 class="pt-4 text-section font-semibold">Статусы</h2>
          <div class="flex flex-wrap gap-2">
            <UiBadge tone="success">Активна</UiBadge>
            <UiBadge tone="warning">На паузе</UiBadge>
            <UiBadge dot tone="danger">Аннулирован</UiBadge>
            <UiBadge dot tone="brand">Тестовый</UiBadge>
            <UiBadge dot>Черновик</UiBadge>
            <UiBadge size="sm">Архив</UiBadge>
          </div>
          <div class="ui-list">
            <p class="ui-list-heading px-4 py-2">Сертификаты в списках</p>
            <div class="flex flex-wrap gap-x-4 gap-y-2 px-4 py-3">
              <CertificateStatus status="ISSUED" />
              <CertificateStatus status="REDEEMED" />
              <CertificateStatus status="EXPIRED" />
              <CertificateStatus status="VOIDED" />
            </div>
            <div
              role="status"
              aria-label="Загрузка строки"
              class="flex justify-between gap-4 border-t border-border px-4 py-3"
            >
              <UiSkeleton width-class="w-1/2" />
              <UiSkeleton width-class="w-1/4" />
            </div>
          </div>
          <div class="flex flex-wrap gap-6">
            <UiStockGauge label="Осталось" :remaining="9" :cap="12" />
            <UiStockGauge label="Мало" :remaining="2" :cap="12" />
            <UiStockGauge label="Нет" :remaining="0" :cap="12" />
          </div>
          <div class="flex flex-wrap gap-2">
            <UiButton
              variant="secondary"
              @click="
                push({ title: 'Подарок погашен', description: 'REME-7KQ2M9PX', tone: 'success' })
              "
            >
              Показать уведомление
            </UiButton>
          </div>
        </div>
      </section>

      <section aria-labelledby="gallery-nav" class="space-y-4">
        <h2 id="gallery-nav" class="text-section font-semibold">Навигация и меню</h2>
        <div class="grid gap-6 md:grid-cols-2">
          <div class="min-w-0 space-y-4">
            <UiTabs
              v-model="tab"
              :items="[
                { id: 'all', label: 'Все', count: 12 },
                { id: 'active', label: 'Активные', count: 3 },
              ]"
              aria-label="Статус акции"
            />
            <!-- Narrow box: the edge fade appears only on the side that hides tabs. -->
            <p class="text-caption text-ink-secondary">
              Фильтр в узком контейнере прокручивается; край затухает только со стороны скрытых
              вкладок.
            </p>
            <div class="max-w-[17rem]">
              <UiTabs
                v-model="filter"
                :items="[
                  { id: 'all', label: 'Все', count: 12 },
                  { id: 'active', label: 'Активные', count: 3 },
                  { id: 'paused', label: 'На паузе', count: 1 },
                  { id: 'ended', label: 'Завершённые', count: 6 },
                  { id: 'archived', label: 'Архив', count: 2 },
                ]"
                aria-label="Фильтр акций, узкий контейнер"
              />
            </div>
            <p class="text-caption text-ink-secondary">
              На узком экране разделы настроек получают короткие названия.
            </p>
            <div class="max-w-[21rem]">
              <UiTabs
                v-model="section"
                :items="settingsTabs"
                wrap
                aria-label="Разделы настроек, узкий контейнер"
              />
            </div>
            <p class="text-caption text-ink-secondary">
              Переключатель вида занимает всю строку. Ширина вкладок учитывает длину названия.
            </p>
            <div class="max-w-[22.5rem]">
              <UiTabs
                v-model="pane"
                variant="segmented"
                stretch
                :items="[
                  { id: 'settings', label: 'Настройки' },
                  { id: 'preview', label: 'Предпросмотр' },
                ]"
                aria-label="Рабочая область, на всю ширину"
              />
            </div>
            <UiTabs
              v-model="segment"
              variant="segmented"
              :items="[
                { id: 'week', label: 'Неделя' },
                { id: 'month', label: 'Месяц' },
                { id: 'all', label: 'Всё время', disabled: true },
              ]"
              aria-label="Период"
            />
          </div>

          <div class="space-y-4">
            <div class="flex flex-wrap items-center gap-2">
              <UiButton variant="ghost">Настроить</UiButton>
              <UiButton variant="ghost">Ссылка и Tilda</UiButton>
              <UiMenu
                :items="rowMenu"
                label="Ещё действия: Весенние уходы"
                :icon="MoreHorizontal"
                icon-only
                @select="onRowMenu"
              />
              <UiMenu
                :items="viewMenu"
                label="Вид"
                :icon="SlidersHorizontal"
                @select="
                  (id) => {
                    if (id === 'wheel' || id === 'result') screenState = id
                  }
                "
              />
              <UiButton variant="ghost" icon-only aria-label="Выйти" title="Выйти">
                <LogOut aria-hidden="true" class="size-4" />
              </UiButton>
            </div>
            <p class="text-caption text-ink-secondary" aria-live="polite">
              Последнее действие меню: {{ lastMenuAction }}
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="gallery-empty" class="space-y-4">
        <h2 id="gallery-empty" class="text-section font-semibold">Пустые состояния</h2>
        <div class="grid gap-4 md:grid-cols-2">
          <UiEmptyState
            :icon="SearchX"
            title="Заявок по выбранным фильтрам нет"
            description="Измените поиск или сбросьте фильтры."
          >
            <UiButton variant="secondary">Сбросить фильтры</UiButton>
          </UiEmptyState>
          <UiEmptyState
            tone="danger"
            title="Не удалось загрузить заявки"
            description="Проверьте соединение и попробуйте ещё раз."
          >
            <UiButton variant="secondary">Повторить</UiButton>
          </UiEmptyState>
        </div>
      </section>

      <section aria-labelledby="gallery-campaign">
        <h2 id="gallery-campaign" class="text-section font-semibold">Страница акции</h2>
        <div class="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <UiSelect v-model="presetId" label="Оформление" :options="presetOptions" />
          <UiSelect
            v-model="viewport"
            label="Экран"
            :options="[
              { value: 'desktop', label: 'Десктоп', disabled: compact },
              { value: 'iphone', label: 'Смартфон' },
              { value: '360', label: 'Компактный экран' },
            ]"
          />
          <UiSelect
            v-model="screenState"
            label="Состояние"
            :options="[
              { value: 'wheel', label: 'Участие' },
              { value: 'result', label: 'Сертификат' },
              { value: 'loading', label: 'Загрузка' },
              { value: 'prestart', label: 'Скоро начнётся' },
              { value: 'paused', label: 'На паузе' },
              { value: 'ended', label: 'Завершена' },
              { value: 'exhausted', label: 'Подарки закончились' },
              { value: 'already-participated', label: 'Повторное участие' },
              { value: 'maintenance', label: 'Временно недоступна' },
            ]"
          />
          <UiSelect
            v-if="screenState === 'result'"
            v-model="resultStatus"
            label="Статус сертификата"
            :options="[
              { value: 'ISSUED', label: 'Действует' },
              { value: 'REDEEMED', label: 'Погашен' },
              { value: 'EXPIRED', label: 'Истёк срок' },
              { value: 'VOIDED', label: 'Аннулирован' },
            ]"
          />
          <template v-else>
            <UiSelect v-model="sectorCount" label="Секторы" :options="sectorOptions" />
            <UiSelect
              v-model="labelSet"
              label="Подписи подарков"
              :options="[
                { value: 'amounts', label: 'Суммы' },
                { value: 'services', label: 'Названия услуг' },
              ]"
            />
          </template>
        </div>
        <div class="h-[min(78dvh,46rem)] bg-surface-elevated p-3">
          <PreviewStageFrame
            :campaign="campaign"
            :viewport="viewport"
            :screen-state="screenState"
            :result-status="resultStatus"
            @spin-complete="screenState = 'result'"
          />
        </div>
      </section>
    </div>

    <UiDialog
      v-model:open="dialogOpen"
      title="Публикация акции"
      description="Пример окна подтверждения."
      size="sm"
    >
      <template #footer>
        <UiButton variant="secondary" @click="dialogOpen = false">Отмена</UiButton>
        <UiButton @click="dialogOpen = false">Подтвердить</UiButton>
      </template>
    </UiDialog>

    <UiDialog
      v-model:open="endDialogOpen"
      title="Завершить «Весенние уходы»?"
      description="Страница акции перестанет принимать участие. Выданные сертификаты продолжат действовать."
      size="sm"
    >
      <template #footer>
        <UiButton variant="secondary" @click="endDialogOpen = false">Отмена</UiButton>
        <UiButton variant="danger" @click="endDialogOpen = false"> Завершить акцию </UiButton>
      </template>
    </UiDialog>
  </main>
</template>
