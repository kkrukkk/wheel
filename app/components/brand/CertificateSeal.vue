<script setup lang="ts">
import { MONOGRAM_PATH } from '~~/shared/constants/reme-wordmark'

const sealAngles = Array.from({ length: 32 }, (_, i) => (i * 180) / 32)
const sealRings = [48, 52, 94, 98]
</script>
<template>
  <svg
    viewBox="-100 -100 200 200"
    fill="none"
    aria-hidden="true"
    focusable="false"
    class="pointer-events-none"
  >
    <g stroke="currentColor" stroke-width=".64">
      <ellipse
        v-for="a in sealAngles"
        :key="'petal' + a"
        rx="91"
        ry="55"
        :transform="'rotate(' + a + ')'"
      />
      <circle v-for="r in sealRings" :key="r" :r="r" />
    </g>
    <path :d="MONOGRAM_PATH" transform="scale(1.42) translate(-44.8 -34.1)" fill="currentColor" />
  </svg>
</template>
