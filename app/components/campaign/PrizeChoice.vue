<script setup lang="ts">
import { Check } from '@lucide/vue'
import GiftAmount from './GiftAmount.vue'
import type { CampaignSectorView } from '~~/shared/constants/presets'
import { prizeLimits, prizeSubtitle } from '~~/shared/domain/public-terms'
import { typo } from '~~/shared/domain/typography'

/** Two gifts of equal standing: one size, one ground, nothing chosen in advance. */
defineProps<{ prizes: CampaignSectorView[]; disabled: boolean }>()
const selected = defineModel<string>()
</script>

<template>
  <div class="prize-options" role="radiogroup" aria-labelledby="campaign-contact-heading">
    <label v-for="prize in prizes" :key="prize.id" class="prize-option">
      <input
        v-model="selected"
        type="radio"
        class="sr-only"
        name="gift"
        :value="prize.id"
        :disabled="disabled"
      />
      <span class="prize-mark" aria-hidden="true"><Check /></span>
      <GiftAmount
        tag="span"
        :label="prize.shortLabel"
        :peers="prizes.map((item) => item.shortLabel)"
      />
      <span v-if="prizeSubtitle(prize)" class="gift-subtitle">{{
        typo(prizeSubtitle(prize))
      }}</span>
      <span v-if="prizeLimits(prize).length" class="gift-limits">
        <span v-for="limit in prizeLimits(prize)" :key="limit">{{ typo(limit) }}</span>
      </span>
    </label>
  </div>
</template>

<style scoped>
.prize-options {
  display: grid;
  grid-auto-rows: 1fr;
  gap: 0.75rem;
}
.prize-option {
  container-type: inline-size;
  position: relative;
  display: grid;
  align-content: center;
  color: var(--cmp-paper-ink);
  --cmp-soft: var(--cmp-paper-soft);
  background: var(--cmp-paper);
  border-radius: var(--cmp-card-radius);
  box-shadow:
    inset 0 0 0 1.5px var(--cmp-paper-line),
    0 0.875rem 1.5rem -0.75rem rgb(30 20 8 / 0.3);
  cursor: pointer;
  transition:
    color var(--duration-fast),
    background-color var(--duration-fast),
    box-shadow var(--duration-fast);
}
.prize-option:has(:checked) {
  color: var(--cmp-deep-ink);
  --cmp-soft: color-mix(in srgb, var(--cmp-deep-ink) 84%, var(--cmp-deep));
  background: var(--cmp-deep);
  box-shadow:
    inset 0 0 0 1.5px var(--cmp-line),
    0 0.875rem 1.5rem -0.75rem rgb(30 20 8 / 0.3);
}
.prize-option:has(:focus-visible) {
  outline: 3px solid var(--surface-focus);
  outline-offset: 3px;
}
@media (hover: hover) and (pointer: fine) {
  .prize-option:hover:not(:has(:checked, :disabled)) {
    box-shadow:
      inset 0 0 0 1.5px var(--cmp-deep),
      0 0.875rem 1.5rem -0.75rem rgb(30 20 8 / 0.3);
  }
}
/* Side by side, both names stand on one line, whatever conditions follow them. */
@container campaign-page (min-width: 56rem) {
  .prize-option {
    align-content: start;
  }
}
/* The radio stands in the corner: the amount stops short of it. */
.prize-option .gift-amount {
  margin-top: 0.09em;
  font-size: min(var(--gift-size), calc((100cqi - 2.25rem) / var(--em)));
}
/* The radio itself: an empty ring, then a filled one with a tick. */
.prize-mark {
  position: absolute;
  top: 1rem;
  right: 1rem;
  display: grid;
  place-items: center;
  width: 1.625rem;
  height: 1.625rem;
  border: 1.5px solid var(--cmp-paper-soft);
  border-radius: 50%;
}
.prize-mark svg {
  width: 1rem;
  height: 1rem;
  stroke-width: 2.5;
  opacity: 0;
}
.prize-option:has(:checked) .prize-mark {
  color: var(--cmp-paper-ink);
  background: var(--cmp-deep-cta);
  border-color: var(--cmp-deep-cta);
}
.prize-option:has(:checked) .prize-mark svg {
  opacity: 1;
}
@media (prefers-reduced-motion: no-preference) {
  .prize-mark svg {
    scale: 0.5;
    transition:
      opacity var(--duration-instant),
      scale var(--duration-base) var(--ease-out-standard);
  }
  .prize-option:has(:checked) .prize-mark svg {
    scale: 1;
  }
  /* Both arrive together, so neither looks preferred. */
  .prize-option {
    --reme-rise-distance: 1rem;
    animation: reme-rise var(--duration-reveal) var(--ease-out-standard);
  }
}
@media (forced-colors: active) {
  .prize-option {
    border: 1px solid;
  }
  .prize-option:has(:checked) {
    outline: 3px solid Highlight;
  }
}
</style>
