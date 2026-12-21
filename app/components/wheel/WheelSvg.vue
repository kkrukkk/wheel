<script setup lang="ts">
import {
  buildSlicePath,
  computeSliceLabelLayout,
  FEATURED_SECTOR,
  polarToXY,
  MIN_PHONE_LABEL_PX,
  PHONE_WHEEL_DIAMETER,
  resolveWheelTextMode,
  type WheelSectorDisplay,
  type WheelTextMode,
} from '~~/shared/domain/wheel'
import { hasLowAdjacentSeparation, pickAccessibleInk } from '~~/shared/domain/wcag'
import { MANAGED_UPLOAD_PATH } from '~~/shared/constants/campaign-art'

const props = withDefaults(
  defineProps<{
    sectors: WheelSectorDisplay[]
    textMode?: WheelTextMode
    pointerPosition?: 'top' | 'right'
    dividerColor: string
    dividerWidth?: number
    dividerOpacity?: number
    retainingRingColor: string
    retainingRingWidth?: number
    retainingRingOpacity?: number
    highlightStrokeColor: string
    depletedFill: string
    depletedInk: string
    depletedHatchColor: string
    selectedSectorId?: string | null
    editPrize?: (id: string) => void
    /** The wedge the spin landed on: it stays lit while the others step back. */
    landedSectorId?: string | null
    baseRotationDeg?: number
  }>(),
  {
    textMode: 'auto',
    pointerPosition: 'top',
    dividerWidth: 1.2,
    dividerOpacity: 0.42,
    retainingRingWidth: 1.2,
    retainingRingOpacity: 0.42,
    selectedSectorId: null,
    editPrize: undefined,
    landedSectorId: null,
    baseRotationDeg: 0,
  }
)

const uid = useId()
const bronzeId = `bronze-${uid}`
const sheenId = `wheel-sheen-${uid}`
const hatchId = `wheel-hatch-${uid}`
const highlightClipId = `wheel-highlight-clip-${uid}`

const cx = 250
const cy = 250
const outerRadius = 215
const hubRadius = 47
const labelFontFamily = "var(--font-family-display, 'Geologica Variable', sans-serif)"
const sublabelFontFamily = "var(--font-family-ui, 'Golos Text Variable', sans-serif)"

const WEDGE_ICON_SIZE = 14 // SVG viewBox units, in the gap between the label and rim.

const sliceCount = computed(() => Math.max(1, props.sectors.length))
const sliceDeg = computed(() => 360 / sliceCount.value)
// One layout for every wedge, picked from all the names together (see resolveWheelTextMode).
const textLayout = computed(() =>
  resolveWheelTextMode({
    labels: props.sectors.map((sector) => sector.shortLabel),
    textMode: props.textMode,
    pointerPosition: props.pointerPosition,
  })
)

// Node and the browser may differ in the last bits of sin/cos. Coordinates are rounded where
// they are drawn, so the server markup hydrates without a mismatch; the spin math is untouched.
const round2 = (value: number) => Math.round(value * 100) / 100
function roundPoint<T extends { x: number; y: number }>(point: T): T {
  return { ...point, x: round2(point.x), y: round2(point.y) }
}

/** A flat peg on the rim band at each divider: what the pointer clicks against. */
const rimStuds = computed(() =>
  Array.from({ length: sliceCount.value }, (_, index) =>
    roundPoint(polarToXY(cx, cy, 233, (index * 360) / sliceCount.value))
  )
)

// ResizeObserver reports the untransformed diameter, including in a scaled editor preview.
const disc = useTemplateRef<SVGSVGElement>('disc')
const diameter = ref(PHONE_WHEEL_DIAMETER)
const measure = shallowRef<(line: string) => number>()
const sized = ref(false)
let sizeObserver: ResizeObserver | undefined

onMounted(async () => {
  const svg = disc.value
  if (!svg) return
  sizeObserver = new ResizeObserver(([entry]) => {
    if (!entry?.contentRect.width) return
    diameter.value = entry.contentRect.width
    sized.value = true
  })
  sizeObserver.observe(svg)
  const font = getComputedStyle(svg.querySelector('text') ?? svg).fontFamily
  const spec = '500 100px ' + font
  await document.fonts.load(spec, 'Подарок 0123456789 ₽').catch(() => [])
  if (!svg.isConnected) return
  const context = document.createElement('canvas').getContext('2d')
  if (context) {
    context.font = spec
    measure.value = (line) => context.measureText(line).width / 100
  }
})
onBeforeUnmount(() => sizeObserver?.disconnect())

const computedSlices = computed(() => {
  const list = props.sectors
  const step = sliceDeg.value
  return list.map((sector, index) => {
    const startDeg = index * step
    const endDeg = (index + 1) * step
    const midDeg = startDeg + step / 2
    const path = buildSlicePath(cx, cy, outerRadius, startDeg, endDeg)
    const fill = sector.isDepleted
      ? props.depletedFill
      : sector.featured
        ? `url(#${bronzeId})`
        : sector.colorHex
    const ink = sector.isDepleted
      ? props.depletedInk
      : sector.featured
        ? FEATURED_SECTOR.ink
        : sector.textColorHex || pickAccessibleInk(sector.colorHex, '#1F1D1A', '#FAF8F4')

    const previous = list[(index + list.length - 1) % list.length]!
    const lowSeparation = hasLowAdjacentSeparation(sector.colorHex, previous.colorHex)
    const descriptor = sector.isDepleted ? 'разобран' : sector.shortSublabel
    const options = {
      midDeg,
      sliceCount: list.length,
      baseRotationDeg: props.baseRotationDeg,
      textMode: textLayout.value,
      pointerPosition: props.pointerPosition,
      cx,
      cy,
      outerRadius,
      hubRadius,
      diameter: diameter.value,
      measure: measure.value,
    }
    const label = computeSliceLabelLayout({
      ...options,
      label: sector.shortLabel,
      sublabel:
        list.length <= 6 &&
        diameter.value >= 274 &&
        descriptor &&
        descriptor.length <= (diameter.value >= 460 ? 14 : 10)
          ? descriptor
          : undefined,
    })
    // The numbered key points to the complete offer in the campaign details. Never squeeze
    // a long name into illegible type or show only the first half of a discount amount.
    const numbered =
      (label.fontSize * diameter.value) / 500 < MIN_PHONE_LABEL_PX ||
      label.lines.some((line) => line.endsWith('…'))
    const labelLayout = roundPoint(
      numbered ? computeSliceLabelLayout({ ...options, label: '№' + (index + 1) }) : label
    )

    const iconPos =
      sector.iconPath && MANAGED_UPLOAD_PATH.test(sector.iconPath)
        ? roundPoint(polarToXY(cx, cy, outerRadius - WEDGE_ICON_SIZE / 2 - 3, midDeg))
        : null

    return {
      sector,
      path,
      fill,
      ink,
      labelLayout,
      lowSeparation,
      iconPos,
    }
  })
})

const highlightedItem = computed(() => {
  const targetId = props.landedSectorId || props.selectedSectorId
  if (!targetId) return null
  return computedSlices.value.find((item) => item.sector.id === targetId) ?? null
})
</script>

<template>
  <svg
    ref="disc"
    viewBox="0 0 500 500"
    :data-ready="sized && measure ? '' : undefined"
    class="block h-full w-full overflow-visible select-none"
    :aria-hidden="editPrize ? undefined : true"
  >
    <defs>
      <linearGradient :id="bronzeId" x1="0" y1="0" x2=".9" y2="1">
        <stop
          v-for="[offset, color] in FEATURED_SECTOR.stops"
          :key="offset"
          :offset="offset"
          :stop-color="color"
        />
      </linearGradient>
      <linearGradient :id="sheenId">
        <stop stop-color="#FFFBE3" stop-opacity="0" />
        <stop offset=".53" stop-color="#FFFBE3" stop-opacity=".5" />
        <stop offset="1" stop-color="#FFFBE3" stop-opacity="0" />
      </linearGradient>
      <!-- Subtle matte diagonal hatch for exhausted prizes (low opacity so text stays 100% crisp) -->
      <pattern
        :id="hatchId"
        width="9"
        height="9"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <line
          x1="0"
          y1="0"
          x2="0"
          y2="9"
          :stroke="depletedHatchColor"
          stroke-width="1"
          stroke-opacity="0.48"
        />
      </pattern>

      <clipPath v-if="highlightedItem" :id="highlightClipId">
        <path :d="highlightedItem.path" />
      </clipPath>
    </defs>

    <!-- Rim: a flat band between hairlines with a peg at each divider. Tones come from
         [data-wheel-rim] tokens, so every preset shares one drawing. -->
    <circle cx="250" cy="250" r="245" fill="var(--wheel-band)" />
    <circle
      cx="250"
      cy="250"
      r="244.4"
      fill="none"
      stroke="var(--wheel-band-line)"
      stroke-width="1.2"
    />
    <circle
      cx="250"
      cy="250"
      r="221.5"
      fill="none"
      stroke="var(--wheel-band-line)"
      stroke-width="1"
    />
    <g aria-hidden="true">
      <circle
        v-for="(stud, index) in rimStuds"
        :key="index"
        :cx="stud.x"
        :cy="stud.y"
        r="2.8"
        fill="var(--wheel-band-line)"
      />
    </g>
    <circle cx="250" cy="250" r="218" fill="var(--wheel-hub-bg)" />

    <!-- Rotating Wedges -->
    <g>
      <g
        v-for="item in computedSlices"
        :key="item.sector.id"
        class="transition-opacity duration-[var(--duration-fast)]"
        :class="{ 'wheel-wedge-rest': landedSectorId && item.sector.id !== landedSectorId }"
      >
        <path
          :d="item.path"
          :fill="item.fill"
          :stroke="
            item.sector.featured && !item.sector.isDepleted ? FEATURED_SECTOR.stroke : dividerColor
          "
          :stroke-width="item.lowSeparation ? dividerWidth * 1.25 : dividerWidth"
          :stroke-opacity="item.lowSeparation ? 1 : dividerOpacity"
          stroke-linejoin="round"
        />

        <path
          v-if="item.sector.isDepleted"
          :d="item.path"
          :fill="`url(#${hatchId})`"
          pointer-events="none"
        />
        <image
          v-if="item.iconPos && item.sector.iconPath"
          :href="item.sector.iconPath"
          :x="item.iconPos.x - WEDGE_ICON_SIZE / 2"
          :y="item.iconPos.y - WEDGE_ICON_SIZE / 2"
          :width="WEDGE_ICON_SIZE"
          :height="WEDGE_ICON_SIZE"
          :opacity="item.sector.isDepleted ? 0.45 : 1"
          pointer-events="none"
          aria-hidden="true"
        />

        <g
          class="wheel-label"
          :transform="`rotate(${item.labelLayout.rotationDeg.toFixed(2)} ${item.labelLayout.x.toFixed(2)} ${item.labelLayout.y.toFixed(2)})`"
          pointer-events="none"
        >
          <text
            :x="item.labelLayout.x"
            :y="item.labelLayout.y"
            :fill="item.ink"
            :text-anchor="item.labelLayout.textAnchor"
            :font-size="item.labelLayout.fontSize"
            :font-family="labelFontFamily"
            font-weight="500"
            :letter-spacing="item.labelLayout.fontSize >= 18 ? '-0.02em' : '0em'"
            :text-decoration="item.sector.isDepleted ? 'line-through' : undefined"
            class="tabular-nums"
          >
            <tspan
              v-for="(line, lineIdx) in item.labelLayout.lines"
              :key="lineIdx"
              :x="item.labelLayout.x"
              :y="
                item.labelLayout.y +
                (lineIdx - (item.labelLayout.lines.length - 1) / 2) * item.labelLayout.lineHeight +
                (item.labelLayout.sublabel
                  ? -item.labelLayout.fontSize * 0.08
                  : item.labelLayout.fontSize * 0.34)
              "
            >
              {{ line }}
            </tspan>
          </text>

          <!-- Tier 2 descriptor (<=6 slices): the service, or «разобран» on a depleted prize.
               It sits under the last line, so a two-line name keeps the block centred. -->
          <text
            v-if="item.labelLayout.sublabel"
            :x="item.labelLayout.x"
            :y="
              item.labelLayout.y +
              item.labelLayout.fontSize * 0.78 +
              ((item.labelLayout.lines.length - 1) * item.labelLayout.lineHeight) / 2
            "
            :fill="item.ink"
            :text-anchor="item.labelLayout.textAnchor"
            :font-size="Math.max(item.labelLayout.subFontSize, 5250 / diameter)"
            :font-family="sublabelFontFamily"
            font-weight="500"
            letter-spacing="0.015em"
          >
            {{ item.labelLayout.sublabel }}
          </text>
        </g>
        <!-- The editor shortcut shares the actual wedge geometry, including after rotation. -->
        <path
          v-if="editPrize"
          :d="item.path"
          role="button"
          tabindex="0"
          :aria-label="
            'Изменить сектор «' + (item.sector.fullTitle || item.sector.shortLabel) + '»'
          "
          class="wheel-edit"
          :stroke="item.ink"
          :fill="item.ink"
          @click="editPrize(item.sector.id)"
          @keydown.enter.prevent="editPrize(item.sector.id)"
          @keydown.space.prevent="editPrize(item.sector.id)"
        >
          <title>Изменить подарок · {{ item.sector.shortLabel }}</title>
        </path>
      </g>
    </g>

    <!-- The disc edge -->
    <circle
      :cx="cx"
      :cy="cy"
      :r="outerRadius"
      fill="none"
      :stroke="retainingRingColor"
      :stroke-width="retainingRingWidth"
      :stroke-opacity="retainingRingOpacity"
      pointer-events="none"
    />
    <g
      v-if="landedSectorId && highlightedItem"
      :clip-path="`url(#${highlightClipId})`"
      pointer-events="none"
    >
      <rect x="0" y="0" width="160" height="500" :fill="`url(#${sheenId})`" class="wheel-sheen" />
    </g>
    <!-- Clean Inner-Clipped Highlight for Selected / Winning Sector -->
    <path
      v-if="highlightedItem"
      :key="landedSectorId ? 'landed' : 'selected'"
      :d="highlightedItem.path"
      :clip-path="`url(#${highlightClipId})`"
      fill="none"
      :stroke="highlightStrokeColor"
      stroke-width="6"
      pointer-events="none"
      :class="{ 'wheel-win-outline': landedSectorId }"
    />
  </svg>
</template>

<style scoped>
.wheel-edit {
  cursor: pointer;
  opacity: 0;
  stroke-width: 4;
  fill-opacity: 0.07;
  transition: opacity var(--duration-fast);
}
.wheel-edit:focus-visible {
  outline: none;
  opacity: 1;
}
@media (hover: hover) and (pointer: fine) {
  .wheel-edit:hover {
    opacity: 0.75;
  }
}

/* After the spin the other wedges step back, so the eye lands on the prize under the pointer. */
@keyframes wheel-wedge-rest {
  to {
    opacity: 0.64;
  }
}

.wheel-wedge-rest {
  animation: wheel-wedge-rest var(--duration-reveal) var(--ease-out-standard) both;
}

.wheel-sheen {
  opacity: 0;
}
@media (prefers-reduced-motion: no-preference) {
  .wheel-sheen {
    animation: wheel-sheen var(--duration-reveal) var(--ease-out-standard) both;
  }
}
@keyframes wheel-sheen {
  from {
    transform: translateX(-180px) skewX(-14deg);
    opacity: 0;
  }
  30%,
  68% {
    opacity: 1;
  }
  to {
    transform: translateX(635px) skewX(-14deg);
    opacity: 0;
  }
}

.wheel-win-outline {
  animation: reme-fade-in var(--duration-reveal) var(--ease-out-standard) both;
}
</style>
