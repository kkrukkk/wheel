<script setup lang="ts">
import GiftFace from './GiftFace.vue'
import GiftPaper from './GiftPaper.vue'
import ScratchCard from './ScratchCard.vue'
import type { CampaignSectorView, PresetId } from '~~/shared/constants/presets'
import { dealScratchCard, type ScratchField } from '~~/shared/domain/scratch'

/** The letter and the scratch card. Both only show a gift that the server has already drawn. */
const props = defineProps<{
  mechanic: 'envelope' | 'scratch'
  preset: PresetId
  sectors: CampaignSectorView[]
  heldId?: string
  offer?: boolean
  locked: boolean
  playing: boolean
}>()
const emit = defineEmits<{ start: []; found: [] }>()

const saved = computed(() => props.sectors.find((sector) => sector.id === props.heldId))
const prize = shallowRef<CampaignSectorView>()
const shown = computed(() => prize.value ?? saved.value)
const opened = ref(false)
const fields = shallowRef<ScratchField[] | null>(null)
const card = useTemplateRef<InstanceType<typeof ScratchCard>>('card')
let timer: number | undefined
let finish: (() => void) | undefined
/** The card still waits for the guest: every touch starts its patience anew. */
let waiting = false

const LETTER_MS = 900
/** Three alike stay in sight for a moment, then slide together. */
const MATCH_MS = 650
/** A card left alone opens by itself, so a drawn gift never waits for ever. */
const PATIENCE_MS = 30_000
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

function settle() {
  window.clearTimeout(timer)
  const done = finish
  finish = undefined
  opened.value = true
  done?.()
}

function unseal(index: number) {
  prize.value = props.sectors[index]
  opened.value = true
  timer = window.setTimeout(settle, document.hidden || calm() ? 0 : LETTER_MS)
}

function wait() {
  waiting = true
  window.clearTimeout(timer)
  timer = window.setTimeout(() => card.value?.openAll(), PATIENCE_MS)
}
function matched() {
  waiting = false
  window.clearTimeout(timer)
  timer = window.setTimeout(settle, document.hidden ? 0 : calm() ? 320 : MATCH_MS)
  emit('found')
}

function reveal(index: number, done: () => void, ratio: number) {
  window.clearTimeout(timer)
  finish = done
  if (props.mechanic === 'scratch') {
    const won = props.sectors[index]!
    fields.value = dealScratchCard(
      won.shortLabel,
      props.sectors.filter((sector) => !sector.isDepleted).map((sector) => sector.shortLabel),
      won.id + ratio
    )
    wait()
    return
  }
  opened.value = false
  if (!props.heldId || document.hidden) return unseal(index)
  // Close the first letter before lifting a fresh flap for the second attempt.
  prize.value = undefined
  timer = window.setTimeout(() => unseal(index), 120)
}

function onVisibility() {
  if (document.hidden && finish && !waiting) settle()
}
watch(
  () => props.heldId,
  (id) => {
    if (finish) return
    prize.value = undefined
    opened.value = !!id
    if (!id) fields.value = null
  },
  { immediate: true }
)
onMounted(() => document.addEventListener('visibilitychange', onVisibility))
onBeforeUnmount(() => {
  window.clearTimeout(timer)
  document.removeEventListener('visibilitychange', onVisibility)
})
defineExpose({ spinTo: reveal, openAll: () => card.value?.openAll() })
</script>

<template>
  <div class="reveal campaign-paper-frame" :data-mechanic="mechanic">
    <ScratchCard
      v-if="mechanic === 'scratch'"
      ref="card"
      :preset="preset"
      :disabled="!playing && (locked || !!saved)"
      :fields="fields"
      @start="emit('start')"
      @matched="matched"
      @pointerdown="waiting && wait()"
      @keydown="waiting && wait()"
    />
    <template v-else>
      <GiftPaper :preset="preset" :open="opened">
        <GiftFace
          v-if="shown && !offer"
          class="campaign-paper p-5"
          :prize="shown"
          title="Ваш подарок"
        />
      </GiftPaper>
      <button
        v-if="!locked && !shown"
        type="button"
        class="open-paper"
        aria-label="Распечатать письмо"
        @click="emit('start')"
      />
    </template>
  </div>
</template>

<style scoped>
.reveal {
  position: relative;
  container-type: inline-size;
  display: grid;
  user-select: none;
  -webkit-user-select: none;
}
.reveal > * {
  grid-area: 1 / 1;
}
.open-paper {
  z-index: 1;
  border-radius: 2.4cqw;
}
.open-paper:focus-visible {
  outline-color: var(--cmp-ink);
}
@media (prefers-reduced-motion: no-preference) {
  .open-paper:active {
    box-shadow: inset 0 0 0 100vmax #00000006;
  }
}
</style>
