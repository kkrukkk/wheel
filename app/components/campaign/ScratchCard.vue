<script setup lang="ts">
import GiftAmount from './GiftAmount.vue'
import RemeMark from '~/components/brand/RemeMark.vue'
import { getPresetById, type PresetId } from '~~/shared/constants/presets'
import { MONOGRAM_PATH } from '~~/shared/constants/reme-wordmark'
import {
  SCRATCH_FIELDS,
  SCRATCH_SIGNS,
  scratchFoil,
  type ScratchField,
} from '~~/shared/domain/scratch'
import { pickAccessibleInk } from '~~/shared/domain/wcag'

/**
 * Nine fields under foil. The server has drawn the gift before the first one opens: `fields` is
 * only its picture. A finger, a mouse or a key opens a field; three alike open the rest.
 */
const props = defineProps<{
  preset: PresetId
  /** A miniature for the staff: no buttons, three fields open. */
  still?: boolean
  disabled?: boolean
  fields?: ScratchField[] | null
}>()
const emit = defineEmits<{ start: []; matched: [] }>()

const paper = computed(() => getPresetById(props.preset).envelope)
const metal = computed(() => scratchFoil(paper.value))
const card = computed<ScratchField[]>(
  () => props.fields ?? Array.from({ length: SCRATCH_FIELDS }, () => ({ sign: 'star' as const }))
)
const opened = ref<ReadonlySet<number>>(new Set())
const matched = ref(false)
const isOpen = (index: number) => (props.still ? index % 4 === 0 : opened.value.has(index))

/* The foil has the proportions of the grid: 92 × 82 % of the card, with gaps of 2.4 %. */
const W = 920
const H = 820
const GAP = 24
const FW = (W - 2 * GAP) / 3
const FH = (H - 2 * GAP) / 3
const BRUSH = 136
const CELL = 20
const ENOUGH = 0.36

const foil = useTemplateRef<HTMLCanvasElement>('foil')
const coated = ref(false)
const corner = (index: number) => ({
  x: (index % 3) * (FW + GAP),
  y: Math.floor(index / 3) * (FH + GAP),
})
let cleared: Set<number>[] = []

function outline(ctx: CanvasRenderingContext2D, index: number, inset = 0) {
  const { x, y } = corner(index)
  ctx.beginPath()
  ctx.roundRect(x + inset, y + inset, FW - 2 * inset, FH - 2 * inset, 25)
}

function coat() {
  const ctx = foil.value?.getContext('2d')
  cleared = Array.from({ length: SCRATCH_FIELDS }, () => new Set())
  opened.value = new Set()
  matched.value = false
  stroke = undefined
  coated.value = false
  // Without a canvas the plain foil stays, and the fields open by a tap or a key.
  if (!ctx?.roundRect || typeof Path2D === 'undefined') return
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, W, H)
  const mark = new Path2D(MONOGRAM_PATH)
  for (let index = 0; index < SCRATCH_FIELDS; index++) {
    const { x, y } = corner(index)
    const [dx, dy] = [Math.sin((128 * Math.PI) / 180), -Math.cos((128 * Math.PI) / 180)]
    const half = (FW * dx + FH * dy) / 2
    const [cx, cy] = [x + FW / 2, y + FH / 2]
    const light = ctx.createLinearGradient(
      cx - dx * half,
      cy - dy * half,
      cx + dx * half,
      cy + dy * half
    )
    for (const [offset, color] of metal.value) light.addColorStop(offset, color)
    outline(ctx, index)
    ctx.fillStyle = light
    ctx.fill()
    outline(ctx, index, 1)
    ctx.strokeStyle = 'rgb(255 244 207 / 0.6)'
    ctx.lineWidth = 2
    ctx.stroke()
    // The mark is 47.6 wide with its middle at 44.8 × 34.1; it takes 46 % of the field.
    const scale = (FW * 0.46) / 47.6
    ctx.save()
    ctx.translate(cx - 44.8 * scale, cy - 34.1 * scale)
    ctx.scale(scale, scale)
    ctx.fillStyle = 'rgb(107 74 28 / 0.62)'
    ctx.fill(mark)
    ctx.restore()
  }
  // Both the brush and a single-frame reveal must remove the foil completely.
  ctx.fillStyle = ctx.strokeStyle = '#000'
  ctx.globalCompositeOperation = 'destination-out'
  ctx.lineCap = 'round'
  coated.value = true
}

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** The rest of the foil on a field melts away from the last touch. */
function melt(index: number, from: { x: number; y: number }) {
  const ctx = foil.value?.getContext('2d')
  if (!ctx || !coated.value) return
  // One fast stroke can cross multiple fields before another pointer event.
  const { x, y } = corner(index)
  const cx = Math.max(x, Math.min(x + FW, from.x))
  const cy = Math.max(y, Math.min(y + FH, from.y))
  const began = performance.now()
  const deal = props.fields
  const step = () => {
    if (!foil.value || deal !== props.fields) return
    // A frame's timestamp can precede the pointer event that opened this field.
    const share = calm() ? 1 : Math.min(1, (performance.now() - began) / 190)
    ctx.save()
    outline(ctx, index, -2)
    ctx.clip()
    ctx.beginPath()
    ctx.arc(cx, cy, 40 + share * (FW + FH), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    if (share < 1) requestAnimationFrame(step)
  }
  step()
}

function open(index: number, from?: { x: number; y: number }) {
  if (!props.fields || opened.value.has(index)) return
  const { x, y } = corner(index)
  opened.value = new Set([...opened.value, index])
  melt(index, from ?? { x: x + FW / 2, y: y + FH / 2 })
  if (matched.value) return
  const found = props.fields.filter(
    (field, i) => 'won' in field && field.won && opened.value.has(i)
  )
  if (found.length < 3) return
  matched.value = true
  stroke = undefined
  props.fields.forEach((_, i) => open(i))
  emit('matched')
}
const openAll = () => props.fields?.forEach((_, index) => open(index))
defineExpose({ openAll })

/* ---------------------------------------------------------------- the finger */
let stroke: { id: number; x: number; y: number; moved: number } | undefined

function place(event: PointerEvent) {
  const box = foil.value!.getBoundingClientRect()
  return {
    x: ((event.clientX - box.left) * W) / box.width,
    y: ((event.clientY - box.top) * H) / box.height,
  }
}

function rub(event: PointerEvent) {
  if (!stroke || stroke.id !== event.pointerId) return
  const ctx = foil.value?.getContext('2d')
  if (!ctx) return
  const from = stroke
  const to = place(event)
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  ctx.lineWidth = BRUSH
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(to.x + 0.01, to.y)
  ctx.stroke()
  stroke = { id: from.id, ...to, moved: from.moved + length }

  const reach = BRUSH / 2
  const steps = Math.max(1, Math.ceil(length / CELL))
  const touched = new Set<number>()
  for (let i = 1; i <= steps; i++) {
    const cx = from.x + ((to.x - from.x) * i) / steps
    const cy = from.y + ((to.y - from.y) * i) / steps
    for (let index = 0; index < SCRATCH_FIELDS; index++) {
      if (opened.value.has(index)) continue
      const { x, y } = corner(index)
      if (cx < x - reach || cx > x + FW + reach || cy < y - reach || cy > y + FH + reach) continue
      for (let row = 0; row * CELL < FH; row++)
        for (let column = 0; column * CELL < FW; column++)
          if (Math.hypot(x + (column + 0.5) * CELL - cx, y + (row + 0.5) * CELL - cy) <= reach)
            cleared[index]!.add(row * 100 + column)
      touched.add(index)
    }
  }
  const cells = Math.ceil(FW / CELL) * Math.ceil(FH / CELL)
  for (const index of touched) if (cleared[index]!.size >= cells * ENOUGH) open(index, to)
}

function press(event: PointerEvent) {
  if (!props.fields || matched.value || !event.isPrimary || event.button !== 0) return
  stroke = { id: event.pointerId, ...place(event), moved: 0 }
  try {
    foil.value?.setPointerCapture(event.pointerId)
  } catch {
    // Some in-app browsers lose the pointer before it is captured. A tap still opens the field.
  }
  rub(event)
}
function lift(event: PointerEvent) {
  if (!stroke || stroke.id !== event.pointerId) return
  const { x, y, moved } = stroke
  stroke = undefined
  // A tap opens the whole field: nobody has to rub.
  if (moved > 24 || event.type !== 'pointerup') return
  const index = Math.floor(y / (FH + GAP)) * 3 + Math.floor(x / (FW + GAP))
  if (x >= 0 && x < W && y >= 0 && y < H && x % (FW + GAP) < FW && y % (FH + GAP) < FH)
    open(index, { x, y })
}

// Show only matches the guest has already uncovered. The first gift fills one mark,
// a second copy fills two. Unrelated singletons never signal a possible prize.
const progress = computed(() => {
  const gifts = card.value.flatMap((field, i) =>
    opened.value.has(i) && 'gift' in field ? [field.gift] : []
  )
  if (matched.value) return 3
  if (new Set(gifts).size < gifts.length) return 2
  return gifts.length ? 1 : 0
})

function label(index: number) {
  if (!props.fields) return 'Начать игру'
  const field = card.value[index]!
  if (!opened.value.has(index)) return `Открыть поле ${index + 1}`
  return `Поле ${index + 1}: ` + ('gift' in field ? field.gift : 'без подарка')
}

onMounted(() => {
  if (!props.still) coat()
})
watch([() => props.preset, () => props.fields], () => !props.still && coat(), { flush: 'post' })
</script>

<template>
  <div
    class="scratch"
    :class="{ coated, matched, armed: fields && !matched }"
    :style="{
      '--paper': paper,
      '--ink': pickAccessibleInk(paper, '#2c2013', '#fff6e2'),
      '--foil': `linear-gradient(128deg, ${metal.map(([at, color]) => `${color} ${at * 100}%`).join(', ')})`,
    }"
  >
    <div class="head">
      <RemeMark aria-hidden="true" class="brand" />
      <p v-if="!still && !fields">Найдите три одинаковых</p>
      <span v-else-if="fields" class="progress" role="status">
        <span class="sr-only">Совпадений: {{ progress }} из 3</span>
        <svg
          v-for="i in 3"
          :key="i"
          viewBox="0 0 48 48"
          aria-hidden="true"
          :class="{ filled: progress >= i }"
        >
          <path :d="SCRATCH_SIGNS.star" />
        </svg>
      </span>
    </div>
    <div class="fields">
      <div
        v-for="(field, index) in card"
        :key="index"
        class="scratch-field"
        :class="{ open: isOpen(index), won: matched && 'won' in field && field.won }"
        :style="{ '--dx': 1 - (index % 3), '--dy': 1 - Math.floor(index / 3) }"
      >
        <span v-if="still || fields" class="inside" aria-hidden="true">
          <GiftAmount v-if="'gift' in field" tag="span" :label="field.gift" />
          <svg v-else viewBox="0 0 48 48" class="sign"><path :d="SCRATCH_SIGNS[field.sign]" /></svg>
        </span>
        <span class="foil" aria-hidden="true"><RemeMark variant="monogram" class="mark" /></span>
        <!-- The foil can partially reveal the artwork. Keep it separate from the
             button so keyboard focus never lifts the answer above the canvas. -->
        <button
          v-if="!still"
          type="button"
          class="absolute inset-0 rounded-[inherit]"
          :disabled="disabled"
          :tabindex="fields || index === 0 ? undefined : -1"
          :aria-label="label(index)"
          @click="fields ? open(index) : emit('start')"
        />
      </div>
      <canvas
        v-if="!still"
        ref="foil"
        aria-hidden="true"
        :width="W"
        :height="H"
        @touchstart.prevent
        @pointerdown="press"
        @pointermove="rub"
        @pointerup="lift"
        @pointercancel="lift"
      />
    </div>
  </div>
</template>

<style scoped>
.scratch {
  container-type: inline-size;
  position: relative;
  width: 100%;
  aspect-ratio: 1;
  border-radius: clamp(0.25rem, 3%, 1.125rem);
  background: linear-gradient(
    140deg,
    color-mix(in srgb, var(--paper), white 12%),
    var(--paper) 50%,
    color-mix(in srgb, var(--paper), black 26%)
  );
  box-shadow:
    inset 0 0 0 1px #f3dca566,
    0 1.5rem 2rem -1rem #23150c73,
    0 0.25rem 0.375rem -0.125rem #261a0c45;
}
.head {
  position: absolute;
  inset: 0 5cqw auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3cqw;
  height: 14cqw;
  color: var(--ink);
  /* Part of the drawing: it scales with the card, and the headline of the game repeats it. */
  font-size: 4.2cqw;
  white-space: nowrap;
}
.brand {
  width: 19cqw;
}
.progress {
  display: flex;
  gap: 1cqw;
  stroke: currentColor;
  stroke-width: 2.5;
  fill: none;
}
.progress svg {
  width: 5.2cqw;
}
.progress .filled {
  fill: currentColor;
}
.fields {
  position: absolute;
  inset: 14cqw 4cqw 4cqw;
  display: grid;
  grid-template: repeat(3, 1fr) / repeat(3, 1fr);
  gap: 2.4cqw;
}
.scratch-field {
  container-type: size;
  position: relative;
  display: block;
  border-radius: 2.5cqw;
  background: color-mix(in srgb, var(--paper), black 38%);
  -webkit-tap-highlight-color: transparent;
}
.scratch-field > button:focus-visible {
  outline: 3px solid var(--ink);
  outline-offset: 2px;
}
.inside,
.foil {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  border-radius: 8.6cqw;
}
.inside {
  padding: 3%;
  text-align: center;
  color: var(--cmp-paper-ink);
  background: var(--cmp-paper);
}
.inside :deep(.gift-amount) {
  --gift-size: 2.5rem;
  margin: 0;
  font-size: min(var(--gift-size), calc(92cqw / var(--em, 6)));
  text-wrap: balance;
}
.sign {
  width: 40%;
  fill: none;
  stroke: var(--cmp-paper-soft);
  stroke-width: 1.6;
  stroke-linejoin: round;
}
.foil {
  color: #6b4a1c;
  background: var(--foil);
  box-shadow: inset 0 0 0 1px #fff4cf99;
}
.mark {
  width: 46%;
  opacity: 0.62;
}
/* The canvas takes over from the plain foil that the page arrives with. */
.coated .foil,
.open .foil {
  visibility: hidden;
}
canvas {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.armed.coated canvas {
  pointer-events: auto;
  cursor: grab;
  touch-action: none;
}
.armed canvas:active {
  cursor: grabbing;
}
/* Three alike: they come forward and the rest step back. */
.won {
  z-index: 2;
}
.won .inside {
  box-shadow:
    inset 0 0 0 2px var(--cmp-line),
    0 0.375rem 1rem #2a1a0a59;
}
.matched .scratch-field:not(.won) {
  opacity: 0.5;
}
.matched .won {
  background: none;
}

@media (prefers-reduced-motion: no-preference) {
  .scratch-field {
    transition: opacity 0.25s var(--ease-out-standard);
  }
  .progress .filled {
    animation: match 250ms var(--ease-out-standard);
  }
  /* The three matching gifts come together at the centre. */
  .won .inside {
    animation: gather 210ms 440ms cubic-bezier(0.5, 0, 0.2, 1) forwards;
  }
  @keyframes match {
    45% {
      scale: 1.05;
    }
  }
  @keyframes gather {
    to {
      transform: translate(calc(var(--dx) * 108.26%), calc(var(--dy) * 109.33%));
    }
  }
}
</style>
