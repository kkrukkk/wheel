import { PRESET_IDS, type PresetId } from './presets'

interface CampaignBackdrop {
  id: string
  name: string
  position: string
  thumbnailPosition?: string
  /** Local tint behind text, as a fraction of the theme colour. */
  wash?: number
  fill?: 'glow' | 'silk' | 'mist'
  retired?: true
}

function fill(
  id: string,
  name: string,
  kind: NonNullable<CampaignBackdrop['fill']>
): CampaignBackdrop {
  return { id, name, position: '100% center', fill: kind, wash: 0 }
}

/** An upload or a picture from another theme needs the full text protection. */
export function backdropWash(item?: CampaignBackdrop) {
  return item?.wash ?? 0.84
}

/** The first one is the theme's own; a published page keeps the picture it was saved with. */
export const CAMPAIGN_BACKDROPS: Record<
  PresetId,
  readonly [CampaignBackdrop, ...CampaignBackdrop[]]
> = {
  'reme-graphite': [
    { id: 'white-magnolia', name: 'Белая магнолия', position: '100% center' },
    fill('porcelain-glow', 'Матовый фарфор', 'glow'),
    fill('porcelain-silk', 'Светлый шёлк', 'silk'),
    { id: 'gilt-onyx', name: 'Мрамор с золотом', position: '100% center' },
    { id: 'pearls', name: 'Жемчуг на шёлке', position: '100% center' },
  ],
  'powder-rose': [
    {
      id: 'rose-magnolia',
      name: 'Розовая магнолия',
      position: '100% center',
      thumbnailPosition: '0% center',
    },
    { id: 'rose-silk', name: 'Розовый шёлк', position: '24% center' },
    { id: 'rose-marble', name: 'Розовый мрамор', position: '12% center' },
  ],
  'lilac-morning': [
    { id: 'iris', name: 'Сиреневый ирис', position: '100% center' },
    { id: 'lilac-meadow', name: 'Лавандовый луг', position: '90% center', retired: true },
    { id: 'lilac-linen', name: 'Сиреневая вуаль', position: '84% center' },
    { id: 'lilac-flowers', name: 'Сухоцветы', position: '94% center' },
  ],
  'blue-lagoon': [
    { id: 'blue-water', name: 'Капля на воде', position: '96% center' },
    { id: 'blue-waves', name: 'Голубые волны', position: '12% center' },
    { id: 'blue-morning', name: 'Утренний туман', position: '88% center' },
  ],
  'reme-brass': [{ id: 'daylight', name: 'Утренний свет', position: '100% center' }],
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
  'cherry-velvet': [
    { id: 'cherry-orchid', name: 'Вишнёвая орхидея', position: '100% center', wash: 0.68 },
    fill('cherry-glow', 'Вишнёвый свет', 'glow'),
    fill('cherry-silk', 'Бордовый шёлк', 'silk'),
    { id: 'cherries', name: 'Спелая вишня', position: '100% center' },
  ],
  'mineral-fig': [
    { id: 'satin', name: 'Графитовый атлас', position: '80% center', wash: 0.76 },
    fill('obsidian-mist', 'Дымчатое золото', 'mist'),
    fill('obsidian-glow', 'Мягкий свет', 'glow'),
    { id: 'orchid', name: 'Ночная орхидея', position: '100% center', retired: true },
    { id: 'obsidian', name: 'Грань обсидиана', position: '90% center' },
    { id: 'brass', name: 'Матовая латунь', position: '12% center', retired: true },
    { id: 'smoke', name: 'Дымчатый кварц', position: '12% center', retired: true },
    { id: 'kintsugi', name: 'Кинцуги', position: '12% center' },
  ],
  'botanical-sage': [
    { id: 'fern', name: 'Папоротник', position: '100% center' },
    { id: 'eucalyptus', name: 'Тень эвкалипта', position: '90% center' },
    { id: 'sage', name: 'Листья шалфея', position: '8% center', retired: true },
    { id: 'dew', name: 'Роса на лотосе', position: '90% center' },
    { id: 'mist', name: 'Утренний сад', position: '12% center', retired: true },
    { id: 'herbarium', name: 'Гербарий', position: '94% center', retired: true },
  ],
  'warm-terracotta': [
    { id: 'poppy', name: 'Коралловый мак', position: '100% center' },
    { id: 'peach-linen', name: 'Персиковый лён', position: '12% center' },
    { id: 'clay', name: 'Красная глина', position: '90% center', retired: true },
    { id: 'pottery', name: 'Керамика', position: '6% center', retired: true },
    { id: 'pigment', name: 'Охра и пудра', position: '90% center', retired: true },
    { id: 'salt', name: 'Розовая лагуна', position: '12% center' },
  ],
  'new-year-fir': [
    { id: 'baubles', name: 'Ёлочные шары', position: '4% center' },
    { id: 'fir', name: 'Иней на хвое', position: '18% center' },
    { id: 'ribbon', name: 'Бархатная лента', position: '96% center' },
    { id: 'velvet', name: 'Бархат и золото', position: '83% center' },
    { id: 'candles', name: 'Свет свечей', position: '24% center' },
    { id: 'winter-glass', name: 'Зимнее стекло', position: '76% center' },
  ],
  'midnight-ruby': [
    { id: 'ruby-rose', name: 'Роза в полутени', position: '100% top', wash: 0.46 },
    fill('ruby-silk', 'Алый шёлк', 'silk'),
    fill('ruby-glow', 'Рубиновый свет', 'glow'),
    fill('ruby-mist', 'Винная дымка', 'mist'),
  ],
  sapphire: [
    { id: 'moon-water', name: 'Лунная рябь', position: '100% top', wash: 0.7 },
    fill('sapphire-glow', 'Лунный свет', 'glow'),
    fill('sapphire-mist', 'Синие сумерки', 'mist'),
    fill('sapphire-silk', 'Синий шёлк', 'silk'),
  ],
  amethyst: [
    { id: 'plum-calla', name: 'Лиловая калла', position: '100% top', wash: 0.68 },
    fill('amethyst-mist', 'Лиловая дымка', 'mist'),
    fill('amethyst-silk', 'Сливовый шёлк', 'silk'),
    fill('amethyst-glow', 'Свет аметиста', 'glow'),
  ],
  malachite: [
    { id: 'palm-leaf', name: 'Ветка пальмы', position: '100% top', wash: 0.62 },
    fill('malachite-silk', 'Изумрудный шёлк', 'silk'),
    fill('malachite-glow', 'Бирюзовый свет', 'glow'),
    fill('malachite-mist', 'Патина', 'mist'),
  ],
  'coffee-amber': [
    { id: 'copper-ribbon', name: 'Атласная лента', position: '100% center', wash: 0.68 },
    fill('amber-glow', 'Янтарный свет', 'glow'),
    fill('amber-silk', 'Медный шёлк', 'silk'),
    fill('amber-mist', 'Кофейная дымка', 'mist'),
  ],
}

/** Illustrates the theme in the picker and starts a new campaign. */
export function presetBackdrop(preset: PresetId) {
  return CAMPAIGN_BACKDROPS[preset][0]
}

export function backdropPath(id: string, variant?: 'thumb' | 'portrait') {
  return `/campaign-art/${id}${variant ? '-' + variant : ''}.webp`
}

/** Keep the subject of the small crop on the same side as the wide campaign page. */
export function backdropThumbnail(item: CampaignBackdrop) {
  const position = item.thumbnailPosition ?? item.position
  return {
    src: backdropPath(item.id, 'thumb'),
    style: {
      objectPosition: position.replace('center', 'bottom'),
      transform: parseInt(position) < 50 ? 'scaleX(-1)' : undefined,
    },
  }
}

export function findBackdrop(path?: string | null) {
  if (!path) return
  for (const preset of PRESET_IDS) {
    const item = CAMPAIGN_BACKDROPS[preset].find((item) => backdropPath(item.id) === path)
    if (item) return { ...item, preset }
  }
}

export const HOLIDAY_LOGO = '/campaign-art/wordmark-holiday.png'
export const MANAGED_UPLOAD_PATH = /^\/uploads\/[a-f0-9]{32,64}\.(webp|png|jpg)$/
