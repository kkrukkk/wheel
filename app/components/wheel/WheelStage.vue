<script setup lang="ts">
import RemeMark from '~/components/brand/RemeMark.vue'
import WheelRim from './WheelRim.vue'
import { useWheelSpin } from '~/composables/useWheelSpin'
import { MANAGED_UPLOAD_PATH } from '~~/shared/constants/campaign-art'
import { getPresetById, type PresetId, type WheelRimStyle } from '~~/shared/constants/presets'
import { pickAccessibleInk } from '~~/shared/domain/wcag'
import {
  buildSlicePath,
  FEATURED_SECTOR,
  labelTurn,
  POINTER_GLINT,
  POINTER_PATH,
  WHEEL,
  wheelLabels,
  wheelMetal,
  type WheelSectorDisplay,
  type WheelTextMode,
} from '~~/shared/domain/wheel'

const props = withDefaults(
  defineProps<{
    sectors: WheelSectorDisplay[]
    presetId: PresetId
    rimStyle?: WheelRimStyle
    textMode?: WheelTextMode
    /** The prize being edited: it turns to the pointer and gets an outline. */
    selectedSectorId?: string | null
    /** The wedge a finished spin landed on: it stays lit while the others step back. */
    landedSectorId?: string | null
  }>(),
  { rimStyle: 'architectural', textMode: 'auto', selectedSectorId: null, landedSectorId: null }
)

const { size, centre, disc } = WHEEL
const id = useId()

// Node and the browser may differ in the last bits of sin and cos: round what is drawn.
const share = (value: number) => ((value / size) * 100).toFixed(2)
const step = computed(() => 360 / Math.max(1, props.sectors.length))
const metal = computed(() => wheelMetal(getPresetById(props.presetId).palette, props.rimStyle))

const wedges = computed(() => {
  // Uploads are the only pictures a wedge may load.
  const sectors = props.sectors.map((sector) => ({
    ...sector,
    iconPath: sector.iconPath && MANAGED_UPLOAD_PATH.test(sector.iconPath) ? sector.iconPath : null,
  }))
  const labels = wheelLabels(sectors, props.textMode)
  return sectors.map((sector, index) => {
    const label = labels[index]!
    const { depleted, depletedInk } = metal.value
    return {
      sector,
      label,
      path: buildSlicePath(centre, centre, disc, index * step.value, (index + 1) * step.value),
      fill: sector.isDepleted ? depleted : sector.featured ? `url(#${id}-foil)` : sector.colorHex,
      ink: sector.isDepleted
        ? depletedInk
        : sector.featured
          ? FEATURED_SECTOR.ink
          : pickAccessibleInk(sector.colorHex, '#1F1D1A', '#FBF6EA'),
      // Sizes follow the wheel itself, so a scaled preview and a phone draw the same picture.
      style: {
        left: share(label.x) + '%',
        top: share(label.y) + '%',
        '--title': share(label.size) + 'cqw',
        '--note': label.note ? share(label.note.size) + 'cqw' : undefined,
        '--note-max': label.note ? share(label.noteMax) + 'cqw' : undefined,
        '--icon': label.icon ? share(label.icon) + 'cqw' : undefined,
      },
    }
  })
})

const lit = computed(() => {
  const target = props.landedSectorId || props.selectedSectorId
  return target ? wedges.value.find(({ sector }) => sector.id === target) : undefined
})

const root = ref<HTMLElement | null>(null)
const pointer = ref<HTMLElement | null>(null)
const selectedIndex = computed(() =>
  Math.max(
    0,
    props.sectors.findIndex((sector) => sector.id === props.selectedSectorId)
  )
)
const { angle, settled, spinTo, restore, align, stop, brace, relax } = useWheelSpin({
  root,
  pointer,
  sliceCount: () => props.sectors.length,
  initialIndex: selectedIndex.value,
})
watch([selectedIndex, () => props.sectors.length], ([index]) => align(index), { flush: 'post' })

defineExpose({ spinTo, restore, stop, brace, relax })
</script>

<template>
  <div
    ref="root"
    class="wheel"
    :data-wheel-rim="rimStyle"
    :class="{ 'wheel-landed': landedSectorId }"
    :style="{ '--wheel-angle': angle + 'deg' }"
    aria-hidden="true"
  >
    <!-- The square that turns is clipped to the page's edge: it never widens the document. -->
    <div class="wheel-window">
      <div class="wheel-disc">
        <svg :viewBox="`0 0 ${size} ${size}`">
          <defs>
            <linearGradient :id="`${id}-foil`" x1="0" y1="0" x2=".9" y2="1">
              <stop
                v-for="[offset, color] in FEATURED_SECTOR.stops"
                :key="offset"
                :offset="offset"
                :stop-color="color"
              />
            </linearGradient>
            <pattern
              :id="`${id}-hatch`"
              width="9"
              height="9"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <path d="M0 0V9" :stroke="metal.depletedInk" stroke-opacity=".22" />
            </pattern>
            <clipPath v-if="lit" :id="`${id}-lit`"><path :d="lit.path" /></clipPath>
            <radialGradient
              v-if="landedSectorId"
              :id="`${id}-glow`"
              :cx="centre"
              :cy="centre"
              :r="disc"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0" stop-color="#fff" stop-opacity=".9" />
              <stop offset=".6" stop-color="#fff" stop-opacity=".34" />
              <stop offset="1" stop-color="#fff" stop-opacity="0" />
            </radialGradient>
          </defs>
          <WheelRim :rim="rimStyle" :metal="metal" :sectors="sectors.length" />
          <g v-for="{ sector, path, fill } in wedges" :key="sector.id">
            <path :d="path" :fill="fill" :stroke="metal.divider" stroke-width="1.2" />
            <path v-if="sector.isDepleted" :d="path" :fill="`url(#${id}-hatch)`" />
            <path
              v-if="landedSectorId && sector.id !== landedSectorId"
              :d="path"
              :fill="metal.veil"
              class="wheel-shade"
            />
          </g>
          <circle
            :cx="centre"
            :cy="centre"
            :r="disc"
            fill="none"
            :stroke="metal.edge"
            stroke-width="1.4"
          />
          <path
            v-if="lit && landedSectorId"
            :d="lit.path"
            :fill="`url(#${id}-glow)`"
            class="wheel-glow"
          />
          <path
            v-if="lit"
            :key="landedSectorId ? 'landed' : 'selected'"
            :d="lit.path"
            :clip-path="`url(#${id}-lit)`"
            fill="none"
            :stroke="metal.divider"
            stroke-width="9"
            class="wheel-lit"
          />
        </svg>
        <div
          v-for="{ sector, label, ink, style } in wedges"
          :key="sector.id"
          class="wheel-label"
          :class="{
            'wheel-label-level': label.mode === 'upright',
            'wheel-label-gone': sector.isDepleted,
            'wheel-label-rest': landedSectorId && sector.id !== landedSectorId,
            'wheel-label-won': sector.id === landedSectorId,
          }"
          :style="[
            style,
            label.mode !== 'upright' && { rotate: labelTurn(label, settled).toFixed(2) + 'deg' },
          ]"
        >
          <div class="wheel-words" :style="{ color: ink }">
            <img v-if="sector.iconPath" :src="sector.iconPath" alt="" />
            <span v-for="(line, i) in label.lines" :key="i" class="wheel-title">{{ line }}</span>
            <span v-for="(line, i) in label.note?.lines" :key="'note' + i" class="wheel-note">{{
              line
            }}</span>
          </div>
        </div>
      </div>
    </div>
    <div class="wheel-sheen" :style="{ '--edge': metal.edge }" />
    <div
      class="wheel-hub"
      :style="{ '--hub': metal.hub, color: metal.hubInk, '--ring': metal.divider }"
    >
      <RemeMark variant="monogram" />
    </div>
    <div ref="pointer" class="wheel-pointer">
      <svg viewBox="0 0 24 34">
        <defs>
          <radialGradient :id="`${id}-drop`" cx=".36" cy=".26" r=".82">
            <stop offset="0" stop-color="#fff" stop-opacity=".78" />
            <stop offset=".42" stop-color="#fff" stop-opacity=".12" />
            <stop offset=".62" stop-color="#2a1208" stop-opacity="0" />
            <stop offset="1" stop-color="#2a1208" stop-opacity=".34" />
          </radialGradient>
        </defs>
        <path
          :d="POINTER_PATH"
          :fill="metal.pointer"
          :stroke="metal.pointerEdge"
          stroke-width="1.2"
        />
        <path :d="POINTER_PATH" :fill="`url(#${id}-drop)`" />
        <path
          :d="POINTER_GLINT"
          fill="none"
          stroke="#fff"
          stroke-width="1.7"
          stroke-linecap="round"
          opacity="0.9"
        />
      </svg>
    </div>
  </div>
</template>

<style scoped>
.wheel {
  position: relative;
  container-type: inline-size;
  width: 100%;
  aspect-ratio: 1;
  user-select: none;
  -webkit-user-select: none;
}
/* One soft shadow lifts the wheel off the photograph and off the colour above it. */
.wheel::before {
  content: '';
  position: absolute;
  inset: 0.5%;
  border-radius: 50%;
  box-shadow:
    0 0.35cqw 0.9cqw rgb(30 20 8 / 0.18),
    0 3.25cqw 6cqw -1.75cqw rgb(30 20 8 / 0.38);
}
.wheel-window {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 50%;
}
.wheel-disc {
  position: absolute;
  inset: 0;
  transform: rotate(var(--wheel-angle));
}
.wheel-disc > svg {
  display: block;
  width: 100%;
  height: 100%;
}
.wheel-label {
  position: absolute;
  width: 0;
  height: 0;
}
/* A point on the disc that turns back as much as the disc turns: these words stay level. */
.wheel-label-level {
  transform: rotate(calc(-1 * var(--wheel-angle)));
}
.wheel-words {
  position: absolute;
  display: grid;
  justify-items: center;
  width: max-content;
  translate: -50% -50%;
  text-align: center;
  white-space: nowrap;
}
.wheel-words img {
  width: var(--icon);
  height: var(--icon);
  object-fit: contain;
}
.wheel-title {
  font-family: var(--font-family-display);
  font-size: calc(var(--title) * 0.93);
  font-weight: 380;
  letter-spacing: -0.02em;
  line-height: 1.05;
}
/* On a small wheel the note grows to a readable size, as far as its wedge has room for it. */
.wheel-note {
  font-size: clamp(calc(var(--note) * 0.92), 12.5px, var(--note-max));
  font-weight: 450;
  line-height: 1.2;
}
.wheel-label-gone .wheel-title {
  text-decoration: line-through;
  text-decoration-thickness: 0.06em;
}
.wheel-label-gone img {
  opacity: 0.45;
}
.wheel-hub {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  width: 17%;
  height: 17%;
  margin: auto;
  border-radius: 50%;
  background: radial-gradient(
    circle at 36% 26%,
    color-mix(in srgb, var(--hub), white 24%),
    var(--hub) 58%,
    color-mix(in srgb, var(--hub), black 14%)
  );
  box-shadow:
    0 0 0 max(1.5px, 0.5cqw) var(--ring),
    0 1.2cqw 2.4cqw 0.4cqw rgb(30 20 8 / 0.34);
}
.wheel-hub::before {
  content: '';
  position: absolute;
  inset: 5%;
  border-radius: inherit;
  border: 1px solid color-mix(in srgb, var(--ring) 60%, transparent);
}
.wheel-hub svg {
  width: 56%;
}
/* The light of the room stays where it is while the wheel turns under it. */
.wheel-sheen {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background:
    radial-gradient(circle at 30% 18%, rgb(255 255 255 / 0.14), transparent 44%),
    linear-gradient(152deg, transparent 58%, rgb(30 12 4 / 0.09));
  box-shadow:
    inset 0 0.3cqw 0.3cqw rgb(255 255 255 / 0.34),
    inset 0 -0.5cqw 0.9cqw rgb(20 8 2 / 0.28);
  pointer-events: none;
}
/* The rim catches the light independently of the spinning sectors. */
.wheel-sheen::before,
.wheel-sheen::after {
  content: '';
  position: absolute;
  border-radius: inherit;
}
.wheel-sheen::before {
  inset: 0.18%;
  background: conic-gradient(
    from -28deg,
    #fff7,
    #fff0 12%,
    #351f1321 24%,
    #fff6 37%,
    #fff0 45%,
    #170e0b26 59%,
    #fff5 70%,
    #fff0 77%,
    #29190529 89%,
    #fff7
  );
  mask: radial-gradient(closest-side, transparent 94%, black 94.4%);
}
.wheel-sheen::after {
  inset: 1%;
  border: max(0.5px, 0.2cqw) solid color-mix(in srgb, var(--edge) 70%, transparent);
  box-shadow: 0 0.2cqw 0.2cqw #fff6;
}
[data-wheel-rim]:not([data-wheel-rim='architectural'], [data-wheel-rim='sculpted'])
  .wheel-sheen::after {
  inset: 0.55%;
}
/* A drop with its tip on the axis of the wheel. It swings from its bead when a divider passes. */
.wheel-pointer {
  position: absolute;
  bottom: 93%;
  left: 50%;
  width: clamp(1.5rem, 8.4cqw, 3.5rem);
  translate: -50% 0;
  transform-origin: 50% 34%;
  filter: drop-shadow(0 0.25rem 0.375rem rgb(30 20 8 / 0.35));
}
.wheel-pointer svg {
  display: block;
  width: 100%;
}

/* The wheel has stopped: light runs out along the winning wedge, its gift comes forward and the
   others step back. */
.wheel-shade {
  opacity: 0.5;
}
.wheel-glow {
  opacity: 0.4;
}
.wheel-label-rest .wheel-words {
  opacity: 0.62;
}
.wheel-label-won {
  z-index: 1;
}
.wheel-label-won .wheel-title {
  scale: 1.06;
}
@media (prefers-reduced-motion: no-preference) {
  @keyframes wheel-dim {
    from {
      opacity: 0;
    }
  }
  @keyframes wheel-rest {
    from {
      opacity: 1;
    }
  }
  @keyframes wheel-forward {
    from {
      scale: 1;
    }
  }
  .wheel-landed .wheel-shade {
    animation: wheel-dim 260ms var(--ease-out-standard);
  }
  .wheel-landed .wheel-lit {
    animation: wheel-dim 240ms var(--ease-out-standard);
  }
  .wheel-label-rest .wheel-words {
    animation: wheel-rest 260ms var(--ease-out-standard);
  }
  .wheel-glow {
    animation: wheel-dim 240ms var(--ease-out-standard);
  }
  .wheel-label-won .wheel-title {
    animation: wheel-forward var(--duration-base) var(--ease-out-standard);
  }
}
</style>
