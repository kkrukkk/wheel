<script setup lang="ts">
import QRCode from 'qrcode'

const props = withDefaults(
  defineProps<{
    seed: string
    label?: string
    fgColor?: string
  }>(),
  {
    fgColor: '#1F1D1A',
    label: 'QR-код',
  }
)

/**
 * Generates a real, 100% ISO/IEC 18004 scannable QR code SVG path synchronously
 * (works identically in SSR and browser — scannable by phones & USB 2D reception scanners).
 */
const qrGeometry = computed(() => {
  const payload = props.seed?.trim() || 'https://wheel.reme-clinic.ru'
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' })
  const size = qr.modules.size
  const data = qr.modules.data
  const margin = 2
  const viewSize = size + margin * 2

  const parts: string[] = []
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (data[r * size + c]) {
        parts.push(`M${c + margin} ${r + margin}h1v1h-1z`)
      }
    }
  }

  return {
    viewSize,
    pathD: parts.join(''),
  }
})
</script>

<template>
  <svg
    :viewBox="`0 0 ${qrGeometry.viewSize} ${qrGeometry.viewSize}`"
    shape-rendering="crispEdges"
    role="img"
    :aria-label="label"
    class="block h-full w-full"
  >
    <rect :width="qrGeometry.viewSize" :height="qrGeometry.viewSize" fill="#FFFFFF" />
    <path :d="qrGeometry.pathD" :fill="fgColor" />
  </svg>
</template>
