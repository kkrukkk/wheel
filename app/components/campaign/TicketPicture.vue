<script setup lang="ts">
import GiftBow from './GiftBow.vue'
import { getPresetById, type PresetId } from '~~/shared/constants/presets'

/** The ticket as a small picture: an invitation tied with its ribbon, or a question and its answers. */
const props = defineProps<{ preset: PresetId; asking?: boolean }>()
const palette = computed(() => getPresetById(props.preset).palette)
</script>

<template>
  <span
    class="ticket"
    aria-hidden="true"
    :style="{ '--ribbon': palette.bow, '--cmp-deep': palette.deep }"
  >
    <svg viewBox="0 0 300 380" fill="none">
      <rect width="300" height="380" rx="18" :fill="palette.deep" />
      <template v-if="asking">
        <path d="M0 18A18 18 0 0 1 18 0H282A18 18 0 0 1 300 18V150H0Z" :fill="palette.paper" />
        <g :fill="palette.paperInk">
          <rect x="24" y="30" width="104" height="9" rx="4.5" opacity=".4" />
          <rect x="24" y="58" width="236" height="20" rx="7" />
          <rect x="24" y="90" width="158" height="20" rx="7" />
        </g>
        <g v-for="(width, i) in [150, 178, 128]" :key="width">
          <rect x="24" :y="178 + i * 60" width="252" height="46" rx="9" :fill="palette.paper" />
          <rect
            x="42"
            :y="196 + i * 60"
            :width="width"
            height="10"
            rx="5"
            :fill="palette.paperInk"
            opacity=".62"
          />
        </g>
      </template>
      <template v-else>
        <path d="M0 18A18 18 0 0 1 18 0H282A18 18 0 0 1 300 18V212H0Z" :fill="palette.paper" />
        <g :fill="palette.paperInk">
          <rect x="24" y="30" width="86" height="9" rx="4.5" opacity=".4" />
          <rect x="24" y="54" width="158" height="38" rx="8" />
          <rect x="24" y="112" width="220" height="10" rx="5" opacity=".4" />
          <rect x="24" y="134" width="170" height="10" rx="5" opacity=".4" />
        </g>
        <circle cx="246" cy="58" r="28" :fill="palette.seal" />
        <circle cx="246" cy="58" r="17" :fill="palette.paper" opacity=".85" />
        <rect y="205" width="300" height="14" :fill="palette.bow" />
        <rect x="24" y="262" width="252" height="38" rx="9" :fill="palette.paper" />
        <rect x="24" y="312" width="252" height="42" rx="9" :fill="palette.deepCta" />
      </template>
    </svg>
    <GiftBow v-if="!asking" class="knot" />
  </span>
</template>

<style scoped>
.ticket {
  position: relative;
  display: block;
  height: 100%;
  aspect-ratio: 300/380;
  filter: drop-shadow(0 3cqh 4cqh rgb(30 20 8 / 0.3));
}
.ticket > svg {
  display: block;
  width: 100%;
  height: 100%;
}
.ticket > .knot {
  position: absolute;
  top: 46%;
  right: 8%;
  width: 40%;
  height: auto;
}
</style>
