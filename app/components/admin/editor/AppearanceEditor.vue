<script setup lang="ts">
import {
  backdropPath,
  backdropThumbnail,
  CAMPAIGN_BACKDROPS,
  findBackdrop,
  presetBackdrop,
} from '~~/shared/constants/campaign-art'
import { Check, Upload, X } from '@lucide/vue'
import UiDisclosureToggle from '~/components/ui/UiDisclosureToggle.vue'
import UiButton from '~/components/ui/UiButton.vue'
import PresetPicker from '~/components/admin/PresetPicker.vue'
import WheelAppearance from './WheelAppearance.vue'
import { paintSectors } from '~/utils/wheelPalette'
import { headerColors } from '~/utils/campaignTheme'
import UiSwitch from '~/components/ui/UiSwitch.vue'
import UiTextarea from '~/components/ui/UiTextarea.vue'
import UiInput from '~/components/ui/UiInput.vue'
import LinkCoverPreview from './LinkCoverPreview.vue'
import {
  getPresetById,
  HEADER_STYLES,
  headerStyleLabels,
  type PresetId,
} from '~~/shared/constants/presets'
import type { CampaignEditorPayload } from '~~/shared/schemas/campaign'
import { uploadButton } from '~/utils/editorControls'
import type { MediaControls } from '~/utils/editorMedia'
const draft = defineModel<CampaignEditorPayload>({ required: true })
const appearanceAdvancedOpen = defineModel<boolean>('expanded', { required: true })
defineProps<
  {
    active: boolean
    fieldError: (target: string, sectorIndex?: number) => string | null
  } & MediaControls
>()
const selectedBackdrop = computed(() => findBackdrop(draft.value.appearance.backgroundImagePath))
const preset = computed(() => getPresetById(draft.value.themePreset))

// A saved picture stays selectable when the library changes.
const backgrounds = computed(() =>
  CAMPAIGN_BACKDROPS[draft.value.themePreset].filter(
    (item) => !item.retired || item.id === selectedBackdrop.value?.id
  )
)

// The uploaded background stays offered as a card, so trying a library backdrop and coming
// back does not lose it while the campaign is open.
const customBackground = defineModel<string | null>('background', { required: true })
watch(
  () => draft.value.appearance.backgroundImagePath,
  (path) => {
    if (path && !findBackdrop(path)) customBackground.value = path
  },
  { immediate: true }
)

const noBackdropCard = ref<HTMLButtonElement | null>(null)

/** Forgets the uploaded background in this editor; the saved campaign changes on Save. */
function removeCustomBackground() {
  if (draft.value.appearance.backgroundImagePath === customBackground.value) {
    draft.value.appearance.backgroundImagePath = null
  }
  customBackground.value = null
  // The remove button unmounts with its card: keep focus in the picker.
  void nextTick(() => noBackdropCard.value?.focus())
}

function applyPreset(presetId: PresetId) {
  // A second tap on the chosen theme changes nothing, so it must not mark the draft unsaved.
  if (draft.value.themePreset === presetId) return
  const { rimStyle, wheel } = getPresetById(presetId)
  const previous = selectedBackdrop.value
  if (previous && previous.preset !== presetId)
    draft.value.appearance.backgroundImagePath = backdropPath(presetBackdrop(presetId).id)
  if (draft.value.appearance.rimStyle === preset.value.rimStyle)
    draft.value.appearance.rimStyle = rimStyle
  draft.value.themePreset = presetId
  paintSectors(
    draft.value.sectors.filter((sector) => sector.status === 'ACTIVE'),
    wheel
  )
}

const pageMediaFields = [
  {
    field: 'logoImagePath',
    target: 'logo',
    label: 'Логотип в шапке',
    upload: 'Свой логотип',
    remove: 'Стандартный логотип',
  },
  {
    field: 'ogImagePath',
    target: 'og',
    label: 'Обложка ссылки в соцсетях',
    upload: 'Загрузить обложку',
    remove: 'Авто-обложка',
  },
] as const
</script>
<template>
  <div class="space-y-5">
    <div>
      <h3 class="text-body font-semibold">Фирменное оформление Re’Me</h3>
      <PresetPicker
        :mechanic="draft.appearance.mechanic"
        class="mt-3"
        :model-value="draft.themePreset"
        @update:model-value="applyPreset"
      />
    </div>

    <section class="space-y-3 border-t border-border pt-4">
      <h3 id="header-fill" class="text-body font-semibold">Заливка шапки</h3>
      <div
        class="ui-segmented grid grid-cols-2 @min-[34rem]:grid-cols-4"
        role="group"
        aria-labelledby="header-fill"
      >
        <button
          v-for="style in HEADER_STYLES"
          :key="style"
          type="button"
          :aria-pressed="draft.appearance.headerStyle === style"
          @click="draft.appearance.headerStyle = style"
        >
          <span
            aria-hidden="true"
            class="size-3 shrink-0 rounded-full ring-1 ring-ink/15"
            :style="{ backgroundColor: headerColors(preset.palette, style).fill }"
          />
          {{ headerStyleLabels[style] }}
        </button>
      </div>
    </section>

    <section aria-labelledby="library-title" class="space-y-3 border-t border-border pt-4">
      <div>
        <h3 id="library-title" class="text-body font-semibold">Фон страницы</h3>
      </div>
      <div class="grid grid-cols-2 gap-2.5 @min-[30rem]:grid-cols-3">
        <button
          v-for="item in backgrounds"
          :key="item.id"
          type="button"
          :aria-pressed="selectedBackdrop?.id === item.id"
          class="ui-thumbnail after:left-2"
          :disabled="uploadingMedia"
          @click="draft.appearance.backgroundImagePath = backdropPath(item.id)"
        >
          <img
            v-bind="backdropThumbnail(item)"
            alt=""
            width="220"
            height="124"
            decoding="async"
            class="h-18 w-full object-cover"
          />
          <span
            class="flex w-full flex-1 items-center bg-canvas/60 px-2 py-1.5 text-label text-balance"
            >{{ item.name }}</span
          >
        </button>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <button
          ref="noBackdropCard"
          type="button"
          :aria-pressed="!draft.appearance.backgroundImagePath"
          :disabled="uploadingMedia"
          class="inline-flex min-h-target items-center gap-1 rounded-control text-data font-medium text-accent aria-pressed:font-semibold hover:underline dense:min-h-9"
          @click="draft.appearance.backgroundImagePath = null"
        >
          <Check
            v-if="!draft.appearance.backgroundImagePath"
            class="size-4"
            aria-hidden="true"
          />Без фона
        </button>
        <div v-if="customBackground" class="relative w-36">
          <button
            type="button"
            :aria-pressed="draft.appearance.backgroundImagePath === customBackground"
            class="ui-thumbnail size-full"
            :disabled="uploadingMedia"
            @click="draft.appearance.backgroundImagePath = customBackground"
          >
            <img
              :src="customBackground"
              alt=""
              decoding="async"
              width="220"
              height="124"
              class="h-18 w-full object-cover"
            />
            <span
              class="flex w-full flex-1 items-center bg-canvas/60 px-2 py-1.5 text-label text-balance"
              >Свой фон</span
            >
          </button>
          <!-- The visible chip is small; its hit area grows to 44px around it. -->
          <button
            type="button"
            aria-label="Удалить свой фон"
            class="absolute top-1.5 left-1.5 grid size-7 place-items-center rounded-full bg-surface/90 text-ink shadow-[var(--shadow-control)] ring-1 ring-border before:absolute before:-inset-2 before:content-[''] hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus"
            :disabled="uploadingMedia"
            @click="removeCustomBackground"
          >
            <X class="size-3.5" aria-hidden="true" />
          </button>
        </div>
        <label
          v-else
          :class="[uploadButton, { 'pointer-events-none opacity-60': uploadingMedia }]"
          title="PNG, JPG или WebP до 5 МБ"
        >
          <Upload class="size-4" aria-hidden="true" />
          <span>{{
            uploadingMedia && uploadSection === 'background' ? 'Загрузка…' : 'Загрузить свой'
          }}</span>
          <input
            type="file"
            accept=".png,.jpg,.jpeg,.webp"
            class="sr-only"
            :disabled="uploadingMedia"
            @change="handleMediaUpload($event, 'background')"
          />
        </label>
      </div>
      <p role="status" class="sr-only">
        {{ uploadingMedia && uploadSection === 'background' ? 'Загрузка фона…' : '' }}
      </p>
      <p
        v-if="uploadError && uploadSection === 'background'"
        role="alert"
        class="text-label font-medium text-status-danger"
      >
        {{ uploadError }}
      </p>
      <p
        v-if="selectedBackdrop && selectedBackdrop.preset !== draft.themePreset"
        class="text-caption text-ink-secondary"
      >
        Текущий фон: {{ selectedBackdrop.name }}
      </p>
    </section>

    <WheelAppearance
      v-if="draft.appearance.mechanic === 'wheel'"
      v-model="draft"
      :active="active"
    />

    <!-- ADVANCED APPEARANCE -->
    <div class="border-t border-border pt-4">
      <UiDisclosureToggle
        v-model:open="appearanceAdvancedOpen"
        controls="appearance-advanced-panel"
        label="Обложка ссылки и логотип"
      />

      <div
        v-if="active && appearanceAdvancedOpen"
        id="appearance-advanced-panel"
        class="mt-3 space-y-3.5 border-l-2 border-border pl-3.5 text-label"
      >
        <UiSwitch v-model="draft.appearance.showLogo" label="Показывать логотип RE’ME в шапке" />

        <LinkCoverPreview :draft="draft" />
        <UiTextarea
          v-if="!draft.appearance.ogImagePath"
          v-model="draft.appearance.subtitle"
          data-field="appearance.subtitle"
          :error="fieldError('appearance.subtitle')"
          :maxlength="320"
          label="Подпись на картинке"
          placeholder="Автоматически по доступным подаркам"
          optional-label="необязательно"
          :rows="2"
        />
        <UiInput
          v-model="draft.appearance.metaTitle"
          data-field="appearance.metaTitle"
          :error="fieldError('appearance.metaTitle')"
          :maxlength="120"
          label="Заголовок при отправке ссылки в мессенджере"
        />
        <UiTextarea
          v-model="draft.appearance.metaDescription"
          data-field="appearance.metaDescription"
          :error="fieldError('appearance.metaDescription')"
          :maxlength="260"
          label="Описание при отправке ссылки"
          :rows="2"
        />
        <div class="space-y-3 border-t border-border pt-3">
          <p class="text-caption text-ink-secondary">
            PNG, JPG или WebP до 5 МБ. Для своей обложки подойдёт картинка 1200 × 630.
          </p>
          <div v-for="media in pageMediaFields" :key="media.field" class="space-y-1">
            <p class="font-medium text-ink">{{ media.label }}</p>
            <div class="flex flex-wrap items-center gap-2">
              <label :class="uploadButton">
                <Upload class="size-4" aria-hidden="true" />
                <span>{{ media.upload }}</span>
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp"
                  class="sr-only"
                  :disabled="uploadingMedia"
                  @change="handleMediaUpload($event, media.target)"
                />
              </label>
              <UiButton
                v-if="draft.appearance[media.field]"
                variant="ghost"
                :disabled="uploadingMedia"
                @click="draft.appearance[media.field] = null"
              >
                {{ media.remove }}
              </UiButton>
            </div>
          </div>
          <p
            v-if="uploadingMedia && uploadSection === 'branding'"
            role="status"
            class="text-ink-secondary"
          >
            Загрузка изображения…
          </p>
          <p
            v-if="uploadError && uploadSection === 'branding'"
            role="alert"
            class="font-medium text-status-danger"
          >
            {{ uploadError }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
