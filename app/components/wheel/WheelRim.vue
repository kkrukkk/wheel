<script setup lang="ts">
import type { WheelRimStyle } from '~~/shared/constants/presets'
import { WHEEL, type wheelMetal } from '~~/shared/domain/wheel'
import { rimDetails } from '~~/shared/domain/wheel-rim'

const props = defineProps<{
  rim: WheelRimStyle
  metal: ReturnType<typeof wheelMetal>
  sectors: number
}>()
const id = useId()
const { centre, ring } = WHEEL
const detail = computed(() => rimDetails(props.rim, props.sectors))
</script>

<template>
  <g>
    <circle :cx="centre" :cy="centre" :r="ring" :fill="metal.ring" />
    <g fill="none" :stroke="metal.edge">
      <circle
        v-if="rim !== 'architectural' && rim !== 'medallion'"
        :cx="centre"
        :cy="centre"
        :r="ring - 0.75"
        stroke-width="1.5"
      />
      <circle
        v-for="cut in detail.cuts"
        :key="cut.length"
        :cx="centre"
        :cy="centre"
        :r="detail.middle"
        :stroke-width="cut.length"
        :stroke-dasharray="cut.dash"
        :stroke-dashoffset="cut.offset"
        :opacity="cut.opacity"
      />
      <path v-if="detail.thread" :d="detail.thread" stroke-width="1.25" opacity=".87" />
    </g>
    <defs v-if="rim === 'pearls'">
      <radialGradient :id="id" cx=".34" cy=".25" r=".78">
        <stop offset="0" stop-color="white" />
        <stop offset=".55" :stop-color="metal.edge" />
        <stop offset="1" :stop-color="metal.ring" />
      </radialGradient>
    </defs>
    <circle
      v-for="(stud, i) in detail.studs"
      :key="i"
      :cx="stud.x"
      :cy="stud.y"
      :r="stud.r"
      :fill="rim === 'pearls' ? `url(#${id})` : metal.edge"
      :stroke="metal.edge"
      :stroke-width="rim === 'pearls' ? 0.9 : 0"
    />
  </g>
</template>
