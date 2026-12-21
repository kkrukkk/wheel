import { CURATED_PRESETS, type PresetId } from './presets'

interface CampaignBackdrop {
  id: string
  name: string
  position: string
}

type SixBackdrops = readonly [
  CampaignBackdrop,
  CampaignBackdrop,
  CampaignBackdrop,
  CampaignBackdrop,
  CampaignBackdrop,
  CampaignBackdrop,
]

export const CAMPAIGN_BACKDROPS: Record<PresetId, SixBackdrops> = {
  'brandbook-olive': [
    { id: 'silk', name: 'Шёлк шампань', position: '24% center' },
    { id: 'arch', name: 'Арка из известняка', position: '24% center' },
    { id: 'linen', name: 'Льняное полотно', position: '84% center' },
    { id: 'alabaster', name: 'Срез алебастра', position: '12% center' },
    { id: 'magnolia', name: 'Белая магнолия', position: '6% center' },
    { id: 'ripple', name: 'Круги на воде', position: '96% center' },
  ],
  'warm-travertine': [
    { id: 'travertine', name: 'Солнечный травертин', position: '6% center' },
    { id: 'terraces', name: 'Каменные ступени', position: '94% center' },
    { id: 'dune', name: 'Песчаная волна', position: '24% center' },
    { id: 'reeds', name: 'Тени камыша', position: '90% center' },
    { id: 'canyon', name: 'Слои песчаника', position: '12% center' },
    { id: 'pool', name: 'Термальный источник', position: '12% center' },
  ],
  'mineral-fig': [
    { id: 'obsidian', name: 'Грань обсидиана', position: '90% center' },
    { id: 'brass', name: 'Матовая латунь', position: '12% center' },
    { id: 'smoke', name: 'Дымчатый кварц', position: '12% center' },
    { id: 'satin', name: 'Графитовый атлас', position: '80% center' },
    { id: 'kintsugi', name: 'Кинцуги', position: '12% center' },
    { id: 'orchid', name: 'Ночная орхидея', position: '94% center' },
  ],
  'botanical-sage': [
    { id: 'sage', name: 'Листья шалфея', position: '8% center' },
    { id: 'herbarium', name: 'Гербарий', position: '94% center' },
    { id: 'eucalyptus', name: 'Тень эвкалипта', position: '90% center' },
    { id: 'mist', name: 'Утренний сад', position: '12% center' },
    { id: 'fern', name: 'Папоротник', position: '8% center' },
    { id: 'dew', name: 'Роса на лотосе', position: '90% center' },
  ],
  'warm-terracotta': [
    { id: 'clay', name: 'Красная глина', position: '90% center' },
    { id: 'pottery', name: 'Керамика', position: '6% center' },
    { id: 'pigment', name: 'Охра и пудра', position: '90% center' },
    { id: 'peach-linen', name: 'Персиковый лён', position: '12% center' },
    { id: 'poppy', name: 'Коралловый мак', position: '94% center' },
    { id: 'salt', name: 'Розовая лагуна', position: '12% center' },
  ],
  'new-year-fir': [
    { id: 'fir', name: 'Иней на хвое', position: '18% center' },
    { id: 'velvet', name: 'Бархат и золото', position: '83% center' },
    { id: 'candles', name: 'Свет свечей', position: '24% center' },
    { id: 'winter-glass', name: 'Зимнее стекло', position: '76% center' },
    { id: 'baubles', name: 'Ёлочные шары', position: '4% center' },
    { id: 'ribbon', name: 'Бархатная лента', position: '96% center' },
  ],
}

/** The first backdrop also illustrates the theme in the picker. */
export function presetBackdrop(preset: PresetId) {
  return CAMPAIGN_BACKDROPS[preset][0]
}

export function backdropPath(id: string, variant?: 'thumb' | 'portrait') {
  return `/campaign-art/${id}${variant ? '-' + variant : ''}.webp`
}

export function findBackdrop(path?: string | null) {
  if (!path) return
  for (const preset of CURATED_PRESETS) {
    const item = CAMPAIGN_BACKDROPS[preset.id].find((item) => backdropPath(item.id) === path)
    if (item) return { ...item, preset: preset.id, tone: preset.tone }
  }
}

export const HOLIDAY_LOGO = '/campaign-art/wordmark-holiday.png'
export const MANAGED_UPLOAD_PATH = /^\/uploads\/[a-f0-9]{32,64}\.(webp|png|jpg)$/
