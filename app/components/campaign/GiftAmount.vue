<script setup lang="ts">
import { titleWidth } from '~~/shared/domain/lettering'
import { typo } from '~~/shared/domain/typography'

/**
 * «6 000 ₽» or «Массаж» in the largest type its card allows. The width of the longest part that
 * cannot wrap goes to CSS as `--em`, so one rule fits a gift of any length to a card of any size.
 * Gifts that stand side by side pass each other as `peers` and share one size.
 */
const props = defineProps<{ label: string; tag?: string; peers?: string[] }>()
const words = computed(() => (props.peers ?? [props.label]).map((item) => typo(item).split(' ')))
const em = computed(() => (Math.max(...words.value.flat().map(titleWidth)) * 1.04).toFixed(2))
</script>

<template>
  <component
    :is="tag ?? 'p'"
    class="reme-display gift-amount"
    :class="{ 'gift-amount-long': words.some((parts) => parts.length > 1) }"
    :style="{ '--em': em }"
    >{{ typo(label) }}</component
  >
</template>
