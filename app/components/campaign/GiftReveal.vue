<script setup lang="ts">
import GiftPaper from './GiftPaper.vue'
import GiftFace from './GiftFace.vue'
import type { CampaignSectorView, PresetId } from '~~/shared/constants/presets'
import { MONOGRAM_PATH } from '~~/shared/constants/reme-wordmark'
import { paperColors } from '~~/shared/domain/mechanic'
import { prizeSubtitle } from '~~/shared/domain/public-terms'
import { typo } from '~~/shared/domain/typography'

const props = defineProps<{
  mechanic: 'envelope' | 'scratch'
  preset: PresetId
  sectors: CampaignSectorView[]
  heldId?: string
  offer?: boolean
  locked: boolean
}>()
const emit = defineEmits<{ start: [] }>()
const prize = shallowRef<CampaignSectorView>()
const shown = computed(() => prize.value ?? props.sectors.find((s) => s.id === props.heldId))
const detail = computed(() => (shown.value ? typo(prizeSubtitle(shown.value)) : ''))
const opened = ref(false)
const armed = ref(false)
const foil = ref<HTMLCanvasElement>()
const cleared = new Set<number>()
let timer: number | undefined
let finish: (() => void) | undefined
let pointer: number | undefined
let previous: { x: number; y: number } | undefined
// The light passes once, when the guest's own scratching finishes the card, not on a restore.
const passing = ref(false)

/* The foil bitmap keeps the gilt field's 84 x 64 % proportions, so the brush stays round. */
const FOIL_W = 800
const FOIL_H = 384
const CELL = 16
const COLS = FOIL_W / CELL
const ROWS = FOIL_H / CELL
const BRUSH = 120

function mix(a: string, b: string, share: number) {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16)
  return (
    '#' +
    [0, 1, 2]
      .map((i) =>
        Math.round(channel(a, i) * (1 - share) + channel(b, i) * share)
          .toString(16)
          .padStart(2, '0')
      )
      .join('')
  )
}

// Draw only the coating. Neither the amount nor the prize is chosen here.
function coat() {
  const canvas = foil.value
  const ctx = canvas?.getContext('2d', { alpha: true })
  if (!canvas || !ctx) return false
  const { width, height } = canvas
  // A second attempt reuses this canvas: reset the eraser state left by the first one.
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
  ctx.lineWidth = 1
  // Brandbook golds, warmed or cooled by the theme's paper so each preset gets its own metal.
  const paper = paperColors[props.preset]
  const gold = ctx.createLinearGradient(0, 0, width, height * 0.9)
  for (const [offset, color] of [
    [0, '#c39a52'],
    [0.2, '#f6e3b0'],
    [0.38, '#d8b46e'],
    [0.56, '#fbecc2'],
    [0.72, '#ddbb78'],
    [0.9, '#f2d79e'],
    [1, '#b8893f'],
  ] as const)
    gold.addColorStop(offset, mix(color, paper, 0.14))
  ctx.fillStyle = gold
  ctx.fillRect(0, 0, width, height)
  // Embossed monograms on a staggered grid: a dark edge below, a light edge above.
  const mark = new Path2D(MONOGRAM_PATH)
  const scale = 0.9
  for (let row = 0; row * 62 < height + 40; row++)
    for (let col = -1; col * 104 < width + 60; col++) {
      const x = col * 104 + (row % 2) * 52 + 14
      const y = row * 62 + 8
      for (const [dx, dy, color] of [
        [1.2, 1.6, 'rgba(92,58,14,.2)'],
        [-0.8, -1, 'rgba(255,248,214,.42)'],
      ] as const) {
        ctx.setTransform(scale, 0, 0, scale, x + dx - 21 * scale, y + dy - 20.5 * scale)
        ctx.fillStyle = color
        ctx.fill(mark)
      }
    }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  // A fixed grain, painted only once per attempt and independent of the draw.
  for (let i = 1; i <= 9000; i++) {
    ctx.fillStyle = i % 2 ? '#fff7ce66' : '#69451930'
    ctx.fillRect((i * 137.19) % width, (i * i * 31.17) % height, 1.6, 1.6)
  }
  ctx.globalCompositeOperation = 'destination-out'
  cleared.clear()
  ctx.strokeStyle = '#000'
  ctx.lineCap = 'round'
  ctx.lineWidth = BRUSH
  return true
}

/* Gold dust from under the finger, and a glare that follows it. Decoration only, never in reduced motion. */
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const dust = ref<Array<{ id: number; x: number; y: number; dx: number; dy: number }>>([])
const glare = ref<number | null>(null)
let dustCount = 0
let lastDust = 0
function sparkle(x: number, y: number) {
  const now = performance.now()
  if (still() || now - lastDust < 60) return
  lastDust = now
  const i = ++dustCount
  const grain = {
    id: i,
    x: (x / FOIL_W) * 100,
    y: (y / FOIL_H) * 100,
    dx: ((i * 37) % 24) - 12,
    dy: -(((i * 23) % 18) + 6),
  }
  dust.value = [...dust.value.slice(-11), grain]
}
function settle(id: number) {
  dust.value = dust.value.filter((grain) => grain.id !== id)
}

function finishReveal() {
  window.clearTimeout(timer)
  const done = finish
  finish = undefined
  armed.value = false
  pointer = undefined
  previous = undefined
  glare.value = null
  opened.value = true
  done?.()
}

function uncover() {
  if (!armed.value) return
  armed.value = false
  glare.value = null
  passing.value = !still()
  opened.value = true
  window.clearTimeout(timer)
  timer = window.setTimeout(finishReveal, still() ? 0 : 480)
}

function erase(e: PointerEvent) {
  const canvas = foil.value
  if (!armed.value || !canvas || pointer !== e.pointerId) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return uncover()
  const r = canvas.getBoundingClientRect()
  if (!r.width || !r.height) return
  const x = ((e.clientX - r.left) * canvas.width) / r.width
  const y = ((e.clientY - r.top) * canvas.height) / r.height
  ctx.beginPath()
  ctx.moveTo(previous?.x ?? x, previous?.y ?? y)
  ctx.lineTo(x + 0.01, y)
  ctx.stroke()
  const from = previous ?? { x, y }
  previous = { x, y }
  glare.value = still() ? null : Math.min(100, Math.max(0, (x / FOIL_W) * 100))
  sparkle(x, y)
  // Mirror the round brush on the cell grid. No GPU reads or double counting.
  const reach = BRUSH / 2 / CELL
  const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / CELL))
  for (let i = 1; i <= steps; i++) {
    const cx = (from.x + ((x - from.x) * i) / steps) / CELL
    const cy = (from.y + ((y - from.y) * i) / steps) / CELL
    for (
      let row = Math.max(0, Math.floor(cy - reach));
      row <= Math.min(ROWS - 1, cy + reach);
      row++
    )
      for (
        let col = Math.max(0, Math.floor(cx - reach));
        col <= Math.min(COLS - 1, cx + reach);
        col++
      )
        if ((col + 0.5 - cx) ** 2 + (row + 0.5 - cy) ** 2 <= reach ** 2)
          cleared.add(COLS * row + col)
  }
  if (cleared.size >= COLS * ROWS * 0.35) uncover()
}

function startStroke(e: PointerEvent) {
  if (!armed.value || !e.isPrimary || e.button !== 0) return
  pointer = e.pointerId
  previous = undefined
  try {
    foil.value?.setPointerCapture(pointer)
  } catch {
    // Some WebViews lose the pointer before capture. Keep the skip action available.
    endStroke()
    return
  }
  erase(e)
}
function endStroke() {
  pointer = undefined
  glare.value = null
}

function reveal(index: number, done: () => void) {
  opened.value = false
  if (!document.hidden && props.heldId && props.mechanic === 'envelope') {
    // Close the first letter before lifting a fresh flap for the second attempt.
    prize.value = undefined
    finish = done
    timer = window.setTimeout(() => show(index, done), 120)
    return
  }
  show(index, done)
}

function show(index: number, done: () => void) {
  prize.value = props.sectors[index]
  finish = done
  if (document.hidden) return finishReveal()
  if (props.mechanic === 'envelope') {
    opened.value = true
    timer = window.setTimeout(finishReveal, still() ? 0 : 1180)
    return
  }
  if (!coat()) return finishReveal()
  passing.value = false
  dust.value = []
  armed.value = true
  // The visitor can always skip. Never leave a successful issue stuck in an animation.
  timer = window.setTimeout(finishReveal, 30000)
}

function onVisibility() {
  if (document.hidden && finish) finishReveal()
}
watch(
  () => props.heldId,
  (id) => {
    if (!finish) {
      prize.value = undefined
      opened.value = !!id
    }
  },
  { immediate: true }
)
// The closed card already wears its foil: the guest sees what there is to scratch.
watch(
  () => props.preset,
  () => {
    if (props.mechanic === 'scratch' && !armed.value) void nextTick(coat)
  }
)
onMounted(() => {
  document.addEventListener('visibilitychange', onVisibility)
  if (props.mechanic === 'scratch') coat()
})
onBeforeUnmount(() => {
  window.clearTimeout(timer)
  document.removeEventListener('visibilitychange', onVisibility)
})
defineExpose({ spinTo: reveal, uncover, armed })
</script>

<template>
  <div
    class="reveal campaign-paper-frame"
    :data-mechanic="mechanic"
    :class="{ armed, opened, passing }"
  >
    <GiftPaper :mechanic="mechanic" :preset="preset" :open="opened || armed">
      <GiftFace
        v-if="mechanic === 'envelope' && shown && !offer"
        :prize="shown"
        title="Ваш подарок"
      />
      <template v-else-if="mechanic === 'scratch'">
        <div v-if="shown" class="gift" aria-hidden="true">
          <strong class="amount reme-display" :class="{ long: shown.shortLabel.length > 9 }">{{
            typo(shown.shortLabel)
          }}</strong>
          <span v-if="detail" class="detail">{{ detail }}</span>
        </div>
        <canvas
          ref="foil"
          aria-hidden="true"
          :width="FOIL_W"
          :height="FOIL_H"
          @pointerdown="startStroke"
          @pointermove="erase"
          @pointerup="endStroke"
          @pointercancel="endStroke"
          @lostpointercapture="endStroke"
        />
        <span
          aria-hidden="true"
          class="glare"
          :class="{ on: glare !== null }"
          :style="glare === null ? undefined : { '--x': glare + '%' }"
        />
        <span
          v-for="grain in dust"
          :key="grain.id"
          aria-hidden="true"
          class="dust"
          :style="{
            left: grain.x + '%',
            top: grain.y + '%',
            '--dx': grain.dx + 'px',
            '--dy': grain.dy + 'px',
          }"
          @animationend="settle(grain.id)"
        />
        <span v-if="!opened && !armed" aria-hidden="true" class="hint">Ваш подарок</span>
      </template>
    </GiftPaper>
    <button
      v-if="!locked && !shown"
      type="button"
      class="open-paper"
      :aria-label="mechanic === 'envelope' ? 'Распечатать письмо' : 'Начать стирание'"
      @click="emit('start')"
    />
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
.reveal > .paper,
.open-paper {
  grid-area: 1 / 1;
}
.open-paper {
  z-index: 1;
  border-radius: 0.6cqw;
}
[data-mechanic='scratch'] .open-paper {
  border-radius: 3.3cqw;
}
.open-paper:focus-visible {
  outline-color: var(--cmp-ink);
}

/* The field under the foil fits the amount and its caption. The ticket adds the full terms. */
.gift {
  display: grid;
  justify-items: center;
  gap: 3cqw;
  max-width: 91%;
  text-align: center;
  color: var(--cmp-cert-face-ink);
}
.amount {
  font-size: 14.5cqw;
  line-height: 1.02;
  font-weight: 400;
  letter-spacing: -0.04em;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.amount.long {
  font-size: 8cqw;
}
.detail {
  font-size: 4cqw;
  line-height: 1.3;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  overflow: hidden;
  text-wrap: balance;
}

canvas,
.hint {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
canvas {
  pointer-events: none;
}
/* GiftPaper is "open" while the card is armed: only the stage's own state hides the foil. */
.reveal.opened canvas {
  opacity: 0;
}
.armed canvas {
  pointer-events: auto;
  cursor: crosshair;
  touch-action: none;
}
.hint {
  pointer-events: none;
  font-size: 5cqw;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 500;
  color: #4a3216;
  background: radial-gradient(ellipse 34% 30% at center, #fff4d6d9, #fff4d600);
}
.glare,
.dust {
  position: absolute;
  pointer-events: none;
}
.glare {
  inset: -10% auto -10% 0;
  width: 42%;
  opacity: 0;
  translate: calc(var(--x, -60%) * 2.4 - 50%) 0;
  background: linear-gradient(100deg, #fffbe600 20%, #fffbe68c 50%, #fffbe600 80%);
}
.dust {
  width: 0.9cqw;
  height: 0.9cqw;
  margin: -0.45cqw 0 0 -0.45cqw;
  rotate: 45deg;
  background: #fff0c2;
  box-shadow: 0 0 0.6cqw #ffe4a3;
}
.dust:nth-child(3n) {
  background: #d8b46e;
}
@media (prefers-reduced-motion: no-preference) {
  .reveal.opened canvas {
    transition: opacity 0.36s ease-out;
  }
  .glare.on {
    opacity: 1;
    transition: translate 0.18s ease-out;
  }
  /* A closed card catches the light now and then, inviting the finger. */
  .reveal:not(.opened) .glare:not(.on) {
    animation: idle 5.2s 1.4s infinite;
  }
  /* The finish: one pass of light across the whole field. */
  .passing .glare {
    animation: pass 0.62s cubic-bezier(0.3, 0.6, 0.3, 1);
  }
  .dust {
    animation: fly 0.7s cubic-bezier(0.2, 0.7, 0.4, 1) forwards;
  }
  .open-paper:active {
    box-shadow: inset 0 0 0 100vmax #00000006;
  }
}
@keyframes fly {
  60% {
    opacity: 1;
  }
  to {
    opacity: 0;
    transform: translate(var(--dx), var(--dy)) scale(0.4);
  }
}
@keyframes idle {
  0%,
  68% {
    opacity: 0;
    translate: -110% 0;
  }
  74% {
    opacity: 0.75;
  }
  96% {
    opacity: 0.75;
  }
  100% {
    opacity: 0;
    translate: 260% 0;
  }
}
@keyframes pass {
  from {
    opacity: 1;
    translate: -110% 0;
  }
  to {
    opacity: 1;
    translate: 260% 0;
  }
}
</style>
