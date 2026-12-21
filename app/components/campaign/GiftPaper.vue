<script setup lang="ts">
import RemeMark from '~/components/brand/RemeMark.vue'
import type { PresetId } from '~~/shared/constants/presets'
import type { Mechanic } from '~~/shared/domain/mechanic'
import { paperColors } from '~~/shared/domain/mechanic'

defineProps<{
  mechanic: Exclude<Mechanic, 'wheel'>
  preset: PresetId
  open?: boolean
}>()
</script>

<template>
  <div
    class="paper"
    :class="[mechanic, { opened: open }]"
    :style="{ '--paper': paperColors[preset] }"
  >
    <template v-if="mechanic === 'envelope'">
      <div class="flap" aria-hidden="true">
        <div class="fold">
          <svg viewBox="0 0 540 340" aria-hidden="true" class="relative z-10">
            <path
              d="M0 10L270 218L540 10"
              fill="none"
              stroke="var(--cmp-paper-trim, #ffe2a1)"
              stroke-width="1.5"
              opacity=".75"
            />
          </svg>
        </div>
        <div class="seal"><RemeMark variant="monogram" class="w-[55%]" /></div>
      </div>
      <div class="insert" aria-hidden="true">
        <slot />
      </div>
      <div class="pocket" aria-hidden="true" />
    </template>
    <template v-else>
      <svg
        aria-hidden="true"
        viewBox="0 0 540 340"
        class="engraving"
        fill="none"
        stroke="var(--cmp-paper-engraving, #edcd91)"
      >
        <g stroke-width=".85" opacity=".55">
          <path
            v-for="i in 32"
            :key="i"
            :d="`M-60 ${92 + i * 6} C${i * 8} 42 ${85 + i * 8} ${290 - i * 9} ${162 + i * 9} -30 M600 ${248 - i * 6} C${540 - i * 8} 298 ${455 - i * 8} ${50 + i * 9} ${378 - i * 9} 370`"
          />
        </g>
        <path d="M33 16H507Q507 33 524 33V307Q507 307 507 324H33Q33 307 16 307V33Q33 33 33 16Z" />
        <path d="M12 12H528V328H12Z" opacity=".45" />
      </svg>
      <RemeMark aria-hidden="true" class="engraved-brand" />
      <div class="gilt"><slot /></div>
    </template>
  </div>
</template>

<style scoped>
/* Decoration only: the open flap rises above the card and must not take taps meant for the form.
   The scratch canvas and the open button in GiftReveal take pointer events on their own. */
.paper {
  position: relative;
  isolation: isolate;
  pointer-events: none;
  width: 100%;
  aspect-ratio: 540/340;
  color: var(--cmp-paper-brand, #f9dc9b);
}
.scratch,
.envelope::before {
  background: linear-gradient(
    140deg,
    color-mix(in srgb, var(--paper), white 10%),
    var(--paper) 50%,
    color-mix(in srgb, var(--paper), black 34%)
  );
  box-shadow:
    0 5cqw 8cqw -4cqw #23150c73,
    0 1cqw 1.5cqw -0.6cqw #261a0c45;
}
.envelope::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
}
.envelope {
  border-radius: 0.6cqw;
  perspective: 190cqw;
}
.flap,
.pocket,
.fold,
.engraving {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.pocket {
  background: linear-gradient(
    110deg,
    color-mix(in srgb, var(--paper), white 12%),
    var(--paper) 39%,
    color-mix(in srgb, var(--paper), black 17%)
  );
  clip-path: polygon(0 0, 50% 58%, 100% 0, 100% 100%, 0 100%);
  border-radius: inherit;
}
.pocket::after,
.fold::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    154deg,
    color-mix(in srgb, var(--paper), white 17%),
    var(--paper) 62%,
    color-mix(in srgb, var(--paper), black 9%)
  );
}
.pocket::after {
  background: linear-gradient(
    27deg,
    var(--paper),
    color-mix(in srgb, var(--paper), black 18%) 50%,
    var(--paper)
  );
  clip-path: polygon(0 100%, 50% 40%, 100% 100%);
}
.flap {
  z-index: 2;
  transform-origin: top;
  transform-style: preserve-3d;
}
.fold {
  filter: drop-shadow(0 1.5cqw 1.4cqw #160e0860);
}
.fold::after {
  clip-path: polygon(0 0, 100% 0, 53% 60%, 51% 61.5%, 49% 61.5%, 47% 60%);
  background: linear-gradient(
    154deg,
    color-mix(in srgb, var(--paper), white 18%),
    var(--paper) 68%,
    color-mix(in srgb, var(--paper), black 9%)
  );
}
.seal {
  position: absolute;
  inset: 56% auto auto 50%;
  translate: -50% -50%;
  width: 21%;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  border-radius: 48% 52% 51% 49% / 49% 48% 52% 51%;
  color: var(--cmp-paper-seal-ink, #593d18);
  background: conic-gradient(
    from 0.7turn,
    #fae6af,
    #986733 11%,
    #d2a659 17%,
    #ffecc4 28%,
    #b88339 42%,
    #f4d08b 56%,
    #ad7730 71%,
    #ffefba 90%,
    #fae6af
  );
  box-shadow:
    inset 0.25cqw 0.4cqw 0.2cqw #ffefbbaa,
    inset -0.25cqw -0.5cqw 0.3cqw #68451d99,
    0 1.3cqw 2.3cqw #10080380;
  -webkit-backface-visibility: hidden;
  backface-visibility: hidden;
  overflow: hidden;
}
.seal::before {
  content: '';
  position: absolute;
  inset: 9%;
  border-radius: 50%;
  box-shadow:
    inset 0.2cqw 0.4cqw 0.5cqw #51310099,
    0 0.3cqw 0.2cqw #fff3bc;
  background: linear-gradient(135deg, #b88643, #ffe4a7 43%, #d4a054 75%, #fce4ad);
}
.seal svg {
  filter: drop-shadow(0.18cqw 0.32cqw 0.1cqw #fff4c5);
}
.insert {
  position: absolute;
  inset: 5% 9% 0;
  overflow: hidden;
  container-type: inline-size;
  background: var(--cmp-cert-face-bg);
  border-radius: var(--radius-card-token);
  opacity: 0;
}
.opened.envelope {
  transform: translateY(26%);
}
.opened .flap {
  transform: rotateX(178deg) scaleY(0.72);
  z-index: -1;
}
/* WebKit can paint the seal through the back of the folded flap. */
.opened .seal {
  visibility: hidden;
}
.opened .insert {
  transform: translateY(-56%);
  opacity: 1;
}
.opened.scratch .gilt {
  background: var(--cmp-cert-face-bg);
}
.scratch {
  overflow: hidden;
  border-radius: 3.3cqw;
}
.engraved-brand {
  position: absolute;
  top: 8.5%;
  left: 40%;
  width: 20%;
}
.gilt {
  position: absolute;
  inset: 24% 6% 9%;
  border-radius: 1.6cqw;
  overflow: hidden;
  display: grid;
  place-items: center;
  color: #422e16;
  background: linear-gradient(
    118deg,
    color-mix(in srgb, #d8aa62, var(--paper) 14%),
    color-mix(in srgb, #fff0ca, var(--paper) 14%) 34%,
    color-mix(in srgb, #e3ba76, var(--paper) 14%) 61%,
    color-mix(in srgb, #c49859, var(--paper) 14%)
  );
}
@media (prefers-reduced-motion: no-preference) {
  .opened.envelope {
    animation: lower 0.7s cubic-bezier(0.19, 0.8, 0.19, 1) both;
  }
  /* Let the paper fall away independently of the ticket that remains in place. */
  .opened.envelope::before,
  .opened .pocket {
    animation: release 0.4s 0.78s ease-in forwards;
  }
  .opened .flap {
    animation:
      open-flap 0.46s cubic-bezier(0.4, 0, 0.23, 1) both,
      release 0.4s 0.78s ease-in forwards;
  }
  .opened .seal {
    transition: visibility 0s 165ms;
  }
  .opened .insert {
    animation: rise 0.82s 0.17s cubic-bezier(0.4, 0, 0.15, 1) both;
  }
  .seal::after {
    content: '';
    position: absolute;
    inset: -15%;
    background: linear-gradient(110deg, transparent 39%, #fffbe695 50%, transparent 61%);
    animation: glint 1.3s 0.45s both;
  }
}
@keyframes release {
  to {
    translate: 0 115%;
    opacity: 0;
  }
}
@keyframes lower {
  from {
    transform: translateY(0);
  }
}
@keyframes open-flap {
  0% {
    transform: rotateX(0deg);
    z-index: 2;
  }
  36% {
    z-index: 2;
  }
  37% {
    z-index: -1;
  }
  100% {
    transform: rotateX(178deg) scaleY(0.72);
    z-index: -1;
  }
}
@keyframes rise {
  0% {
    opacity: 0;
    transform: translateY(0);
  }
  8% {
    opacity: 1;
  }
  100% {
    opacity: 1;
    transform: translateY(-56%);
  }
}
@keyframes glint {
  from {
    transform: translateX(-90%);
  }
  to {
    transform: translateX(90%);
  }
}
</style>
