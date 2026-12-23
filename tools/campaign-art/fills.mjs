// Render the colour fields offline. The page, picker and link cover use the same WebP files.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import '../../scripts/application-imports.mjs'

const { CAMPAIGN_BACKDROPS } = await import('../../shared/constants/campaign-art.ts')
const { getPresetById } = await import('../../shared/constants/presets.ts')
const output = process.argv[2]
if (!output) throw new Error('Укажите каталог для WebP.')
await mkdir(output, { recursive: true })

// Shadow, main light, reflected light. Even the brightest edge can carry the page text.
const lighting = {
  'reme-graphite': ['#FFFFFF', '#D4C7B4', '#D3D6DC'],
  'cherry-velvet': ['#20030D', '#8E1A39', '#69203E'],
  'mineral-fig': ['#09090B', '#644625', '#453C38'],
  'midnight-ruby': ['#090207', '#A00A22', '#640528'],
  sapphire: ['#030817', '#214F93', '#34316F'],
  amethyst: ['#12071C', '#743973', '#3E377B'],
  malachite: ['#001114', '#006A5C', '#214765'],
  'coffee-amber': ['#120908', '#85451D', '#602331'],
}

const falloff = (x) => Math.exp(-x * x)
function field(kind, x, y) {
  if (kind === 'glow') {
    // A broad pool of light behind the wheel.
    const radius = Math.hypot(x, y)
    return [falloff(radius / 1.08), 0.35 * falloff((x + y + 1.45) / 0.8)]
  }
  if (kind === 'mist') {
    // Two different colours entering the frame from opposite corners.
    return [
      falloff((x - 1.05) / 1.25) * falloff((y + 0.93) / 0.82),
      falloff((x + 0.65) / 1.5) * falloff((y - 1.25) / 0.85),
    ]
  }
  // A soft asymmetric fold with a long shadow, no sharp contour.
  const fold = y + 0.54 * x + 0.23 * Math.sin(2.5 * x)
  const crest = fold - 0.35
  return [
    falloff(crest / (crest > 0 ? 0.48 : 0.16)) * falloff(x / 1.9),
    0.86 * falloff((fold + 0.66) / 0.45),
  ]
}

function channels(hex) {
  return [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))
}

async function render(preset, { id, fill }, width, height, suffix) {
  const portrait = height > width
  const [shadow, main, reflected] = lighting[preset].map(channels)
  const base = channels(getPresetById(preset).palette.block)
  const pixels = Buffer.alloc(width * height * 3)
  let offset = 0
  for (let row = 0; row < height; row++) {
    const y = (row / height - (portrait ? 0.52 : 0.48)) * (portrait ? 3 : 2.25)
    for (let column = 0; column < width; column++) {
      const x = (column / width - (portrait ? 0.52 : 0.72)) * (portrait ? 2 : 3.9)
      const [light, bounce] = field(fill, x, y)
      const shade = 0.65 * falloff((x - y + 0.85) / 1.6)
      for (let c = 0; c < 3; c++) {
        const ground = base[c] + (shadow[c] - base[c]) * shade
        const tint = ground + (reflected[c] - ground) * bounce
        pixels[offset++] = Math.round(tint + (main[c] - tint) * light)
      }
    }
  }
  await sharp(pixels, { raw: { width, height, channels: 3 } })
    .webp({ quality: 94 })
    .toFile(join(output, id + suffix + '.webp'))
}

for (const [preset, images] of Object.entries(CAMPAIGN_BACKDROPS)) {
  for (const image of images.filter((item) => item.fill)) {
    await render(preset, image, 1600, 1000, '')
    await render(preset, image, 900, 1400, '-portrait')
    await render(preset, image, 220, 124, '-thumb')
  }
}
