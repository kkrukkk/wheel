<script setup lang="ts">
import { BOW } from '~~/shared/domain/gift-bow'
</script>

<template>
  <svg viewBox="0 0 120 96" fill="none" aria-hidden="true" focusable="false" class="bow">
    <g v-for="side in 2" :key="side" :transform="side === 2 ? 'matrix(-1 0 0 1 120 0)' : undefined">
      <path class="satin" fill-rule="evenodd" :d="BOW.satin" />
      <path class="hollow" :d="BOW.hollow" />
      <path class="thread" :d="BOW.threads" />
    </g>
    <path class="knot" :d="BOW.knot" />
  </svg>
</template>

<style scoped>
.bow {
  display: block;
  overflow: visible;
}
.satin {
  fill: var(--ribbon);
}
.hollow {
  fill: color-mix(in srgb, var(--ribbon) 62%, var(--cmp-deep));
}
.thread {
  stroke: color-mix(in srgb, var(--ribbon) 68%, white);
  stroke-width: 0.6;
}
.knot {
  fill: color-mix(in srgb, var(--ribbon) 82%, var(--cmp-deep));
  stroke: color-mix(in srgb, var(--ribbon) 68%, white);
  stroke-width: 0.6;
}
</style>
