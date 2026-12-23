<script setup lang="ts">
import RemeMark from '~/components/brand/RemeMark.vue'
import { getPresetById, type PresetId } from '~~/shared/constants/presets'

defineProps<{
  preset: PresetId
  open?: boolean
}>()
</script>

<template>
  <div
    class="paper envelope"
    :class="{ opened: open }"
    :style="{ '--paper': getPresetById(preset).envelope }"
  >
    <div class="flap" aria-hidden="true">
      <div class="fold">
        <svg viewBox="0 0 540 340" aria-hidden="true" class="relative z-10">
          <path
            d="M0 10L270 218L540 10"
            fill="none"
            stroke="#ffe2a1"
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
  </div>
</template>

<style scoped>
/* Decoration only: the open flap rises above the card and must not take taps meant for the form.
   The open button in GiftReveal takes pointer events on its own. */
.paper {
  position: relative;
  isolation: isolate;
  pointer-events: none;
  width: 100%;
  aspect-ratio: 540/340;
  color: #f9dc9b;
}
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
  border-radius: 2.4cqw;
}
.flap,
.pocket,
.fold {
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
  color: #593d18;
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
  inset: 5% 9% auto;
  overflow: hidden;
  container-type: inline-size;
  background: var(--cmp-paper);
  border-radius: var(--cmp-radius);
  opacity: 0;
}
.opened.envelope {
  transform: translateY(26%);
}
.opened .flap {
  opacity: 0;
  visibility: hidden;
}
.opened .insert {
  transform: translateY(-56%);
  opacity: 1;
}
@media (prefers-reduced-motion: no-preference) {
  .opened.envelope {
    animation: lower 0.55s cubic-bezier(0.19, 0.8, 0.19, 1) both;
  }
  /* Let the paper fall away independently of the ticket that remains in place. */
  .opened.envelope::before,
  .opened .pocket {
    animation: release 0.31s 0.59s ease-in forwards;
  }
  .opened .flap {
    animation: lift-flap 0.36s 0.04s cubic-bezier(0.4, 0, 0.6, 1) both;
    transition: visibility 0s 0.4s;
  }
  .opened .seal {
    animation: break-seal 0.3s var(--ease-out-standard) both;
  }
  .opened .insert {
    animation: rise 0.65s 0.12s cubic-bezier(0.4, 0, 0.15, 1) both;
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
/* The wax lets go, then the flap slides off upwards. */
@keyframes break-seal {
  to {
    opacity: 0;
    transform: scale(1.1);
  }
}
@keyframes lift-flap {
  from {
    opacity: 1;
  }
  40% {
    opacity: 1;
  }
  to {
    opacity: 0;
    transform: translateY(-22%);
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
</style>
