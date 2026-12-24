import type {
  CampaignStatus,
  EntitlementEffectiveStatus as EntitlementStatus,
  PrizeType,
} from './domain'
import type { WheelSectorDisplay } from '../domain/wheel'

export type { CampaignStatus, EntitlementStatus, PrizeType }

export const PRESET_IDS = [
  'reme-graphite',
  'powder-rose',
  'lilac-morning',
  'blue-lagoon',
  'botanical-sage',
  'warm-terracotta',
  'cherry-velvet',
  'mineral-fig',
  'new-year-fir',
  'midnight-ruby',
  'sapphire',
  'amethyst',
  'malachite',
  'coffee-amber',
  'reme-brass',
  'brandbook-olive',
  'warm-travertine',
] as const
export type PresetId = (typeof PRESET_IDS)[number]

export const WHEEL_RIM_STYLES = [
  'architectural',
  'sculpted',
  'medallion',
  'notches',
  'pearls',
  'brushed',
  'filigree',
] as const
export type WheelRimStyle = (typeof WHEEL_RIM_STYLES)[number]

export const HEADER_STYLES = ['plain', 'deeper', 'tonal', 'button'] as const
export type HeaderStyle = (typeof HEADER_STYLES)[number]
export const headerStyleLabels: Record<HeaderStyle, string> = {
  plain: 'Как фон',
  deeper: 'Глубже',
  tonal: 'В тон теме',
  button: 'В цвет кнопки',
}

export type PublicScreenState =
  | 'wheel'
  | 'result'
  | 'loading'
  | 'prestart'
  | 'paused'
  | 'ended'
  | 'exhausted'
  | 'already-participated'
  | 'maintenance'

/**
 * The colours of one theme, shared by the page, the certificate and the link cover.
 * Words and actions stand on `deep`, on `paper` or on a photograph washed with `block`.
 */
export interface CampaignPalette {
  /** The wheel's ring and hub and the certificate's stub. */
  deep: string
  deepInk: string
  /** Hairlines on the deep colour and the dividers of the wheel. */
  line: string
  /** The light of the theme over its photograph, where the headline, the form and the action are. */
  block: string
  ink: string
  soft: string
  /** The edge of a white field on that light. */
  field: string
  cta: string
  ctaHover: string
  ctaInk: string
  /** The same action on the deep colour. */
  deepCta: string
  deepCtaInk: string
  /** The certificate and every card a guest chooses from. */
  paper: string
  paperInk: string
  paperSoft: string
  paperLine: string
  /** The ribbon of an unclaimed gift and the seal of a certificate, drawn on paper. */
  bow: string
  seal: string
}

/** Light, middle, warm and deep. The deep tone marks a single wedge. */
export type WheelTones = readonly [string, string, string, string]

interface CuratedPreset {
  id: PresetId
  name: string
  subtitle: string
  palette: CampaignPalette
  wheel: WheelTones
  /** The stock of the envelope and the scratch card. */
  envelope: string
  rimStyle: WheelRimStyle
  /** Not offered for new campaigns. Published pages, certificates and covers keep rendering. */
  retired?: boolean
}

export type CampaignSectorView = WheelSectorDisplay & {
  benefitLabel?: string
  fullTitle: string
  serviceLine: string
  codeMode?: 'AUTO_GENERATED' | 'STATIC'
  maxDiscountRub?: number | null
  minCheckRub?: number | null
  eligibleServices: string
  resultHeadlineOverride?: string
  resultDescriptionOverride?: string
  resultImagePath?: string | null
  bookingLabel?: string
  sqnsUrlOverride?: string
  /** Only in the editor's preview: a published page never learns which answer leads where. */
  quizAnswers?: string[]
}

export interface CampaignFormFieldView {
  id: string
  key: 'phone' | 'name' | 'messenger' | 'email' | 'visit_type'
  label: string
  type: 'tel' | 'text' | 'email' | 'select'
  options?: string[]
  enabled: boolean
  required: boolean
  locked?: boolean
}

/** Everything a page needs to look like the campaign it belongs to. */
export type CampaignLook = Pick<
  CampaignViewModel,
  'presetId' | 'headerStyle' | 'backgroundImagePath' | 'logoImagePath' | 'showLogo'
>

export interface CampaignViewModel {
  mechanic: import('../domain/mechanic').Mechanic
  revision?: number
  id: string
  slug: string
  name: string
  status: CampaignStatus
  startsAtLabel: string
  countdownLabel: string
  expiresDisplay: string
  showCountdown: boolean
  exhaustedMode: 'MARK_DEPLETED' | 'AUTO_HIDE'
  presetId: PresetId
  headerStyle: HeaderStyle
  rimStyle: WheelRimStyle
  textMode?: import('../domain/wheel').WheelTextMode
  giftMethod?: import('../domain/gift-delivery').GiftMethod
  availableBots?: import('../domain/gift-delivery').BotChannel[]
  botPhoneRequired?: boolean
  allowRespin?: boolean
  rulesUrl?: string
  rulesSummaryText?: string

  organizerLegalLine?: string
  minAge?: number
  singleUse?: boolean
  transferability?: 'PHONE_BOUND' | 'TRANSFERABLE' | 'CODE_BOUND'
  nonStackable?: boolean
  patientEligibility?: 'ALL' | 'NEW_ONLY' | 'EXISTING_ONLY'
  stackableWithLoyalty?: boolean
  event?: import('../schemas/campaign').InviteEvent | null
  quiz?: import('../schemas/campaign').QuizQuestion[]
  pageLayout: 'form_first' | 'spin_first'
  headline: string
  ctaLabel: string
  resultHeadline: string
  resultDescription: string
  sqnsBookingUrl: string
  showLogo: boolean
  backgroundImagePath?: string | null
  logoImagePath?: string | null
  pdnConsentUrl?: string
  previewDocuments?: { pdn: string; rules: string }

  /** Gifts are being given now: only then is a friend invited. */
  open?: boolean
  /** The clinic has review pages to show after the visit. */
  reviews?: boolean

  customEndedHeadline?: string
  customEndedDescription?: string
  sectors: CampaignSectorView[]
  formFields: CampaignFormFieldView[]
}

/** On dark pages the same light action works on both the page and the ticket stub. */
function darkPalette(
  colors: Omit<CampaignPalette, 'deepInk' | 'deepCta' | 'deepCtaInk' | 'field' | 'paperInk'>
): CampaignPalette {
  return {
    ...colors,
    deepInk: colors.ink,
    deepCta: colors.cta,
    deepCtaInk: colors.ctaInk,
    field: colors.line,
    paperInk: colors.ctaInk,
  }
}

export const CURATED_PRESETS: CuratedPreset[] = [
  {
    id: 'reme-graphite',
    name: 'Графит и золото',
    subtitle: 'Белый мрамор, золотые жилы и мягкий графит',
    rimStyle: 'architectural',
    palette: {
      deep: '#303033',
      deepInk: '#FBF9F5',
      line: '#CFB377',
      block: '#F4F3F1',
      ink: '#232326',
      soft: '#525156',
      field: '#85817A',
      cta: '#303033',
      ctaHover: '#47474C',
      ctaInk: '#FBF9F5',
      deepCta: '#E2CC97',
      deepCtaInk: '#232326',
      paper: '#FFFFFF',
      paperInk: '#232326',
      paperSoft: '#5A595E',
      paperLine: '#DEDBD3',
      bow: '#B8954F',
      seal: '#A2824A',
    },
    wheel: ['#FFFFFF', '#E8E6E2', '#D3B97F', '#303033'],
    envelope: '#4A4A50',
  },
  {
    id: 'powder-rose',
    name: 'Пудровая роза',
    retired: true,
    subtitle: 'Розовая магнолия, атласный шёлк и глубокая роза',
    rimStyle: 'architectural',
    palette: {
      deep: '#8E3F58',
      deepInk: '#FFF6F5',
      line: '#EBC3C6',
      block: '#FBE9EB',
      ink: '#3A1824',
      soft: '#6E3F4E',
      field: '#AD6C7F',
      cta: '#8E3F58',
      ctaHover: '#A24F69',
      ctaInk: '#FFF6F5',
      deepCta: '#FBE0E1',
      deepCtaInk: '#3A1824',
      paper: '#FFFBFA',
      paperInk: '#3A1824',
      paperSoft: '#754655',
      paperLine: '#ECCFD4',
      bow: '#CF8699',
      seal: '#B4687F',
    },
    wheel: ['#FFFAF9', '#F8DFE2', '#E2A6B3', '#8E3F58'],
    envelope: '#E2A6B3',
  },
  {
    id: 'lilac-morning',
    name: 'Лавандовое утро',
    subtitle: 'Прежняя тема, для новых акций не предлагается',
    retired: true,
    rimStyle: 'architectural',
    palette: {
      deep: '#574173',
      deepInk: '#FAF6FF',
      line: '#DCC894',
      block: '#F3EDF9',
      ink: '#271C38',
      soft: '#584A70',
      field: '#8571A3',
      cta: '#574173',
      ctaHover: '#6A5389',
      ctaInk: '#FAF6FF',
      deepCta: '#F0E4C4',
      deepCtaInk: '#271C38',
      paper: '#FFFDFF',
      paperInk: '#271C38',
      paperSoft: '#5F5175',
      paperLine: '#DDD0EA',
      bow: '#A587C6',
      seal: '#876BA8',
    },
    wheel: ['#FEFCFF', '#E9DFF4', '#C3ACDD', '#574173'],
    envelope: '#C3ACDD',
  },
  {
    id: 'blue-lagoon',
    name: 'Голубая лагуна',
    subtitle: 'Прежняя тема, для новых акций не предлагается',
    retired: true,
    rimStyle: 'architectural',
    palette: {
      deep: '#234C66',
      deepInk: '#F4FAFD',
      line: '#DCC894',
      block: '#E9F3F8',
      ink: '#12293A',
      soft: '#3A586A',
      field: '#5A7F94',
      cta: '#234C66',
      ctaHover: '#2F5F7D',
      ctaInk: '#F4FAFD',
      deepCta: '#F1E4BE',
      deepCtaInk: '#12293A',
      paper: '#FDFEFF',
      paperInk: '#12293A',
      paperSoft: '#4A6577',
      paperLine: '#C9DDE8',
      bow: '#6C9FBC',
      seal: '#50819D',
    },
    wheel: ['#FCFEFF', '#DCEBF3', '#A4C7DB', '#234C66'],
    envelope: '#A4C7DB',
  },
  {
    id: 'reme-brass',
    name: 'Светлое золото',
    subtitle: 'Прежняя тема, для новых акций не предлагается',
    rimStyle: 'architectural',
    retired: true,
    palette: {
      deep: '#CDB780',
      deepInk: '#24211C',
      line: '#24211C',
      block: '#F9F1DF',
      ink: '#26231F',
      soft: '#57513F',
      field: '#8A7A55',
      cta: '#24211C',
      ctaHover: '#3A352C',
      ctaInk: '#FFFDF8',
      deepCta: '#24211C',
      deepCtaInk: '#FFFDF8',
      paper: '#FFFDF8',
      paperInk: '#26231F',
      paperSoft: '#5B564B',
      paperLine: '#DCD0AE',
      bow: '#8F7140',
      seal: '#9C7D48',
    },
    wheel: ['#FFFDF8', '#EFE5CC', '#CDB780', '#34322E'],
    envelope: '#34322E',
  },
  {
    id: 'botanical-sage',
    name: 'Утренний сад',
    retired: true,
    subtitle: 'Молодая зелень, папоротник и солнечный свет',
    rimStyle: 'architectural',
    palette: {
      deep: '#1D4A37',
      deepInk: '#F8FBF2',
      line: '#DCCB8E',
      block: '#EBF4E3',
      ink: '#14261D',
      soft: '#3D5446',
      field: '#6B8A70',
      cta: '#1D4A37',
      ctaHover: '#2A6049',
      ctaInk: '#F8FBF2',
      deepCta: '#EADFA6',
      deepCtaInk: '#14261D',
      paper: '#FEFFFB',
      paperInk: '#14261D',
      paperSoft: '#49604F',
      paperLine: '#CFDFC8',
      bow: '#7FA573',
      seal: '#5E8560',
    },
    wheel: ['#FEFFFB', '#DDEBD2', '#A8C795', '#1D4A37'],
    envelope: '#A8C795',
  },
  {
    id: 'warm-terracotta',
    name: 'Коралловый мак',
    subtitle: 'Прежняя тема, для новых акций не предлагается',
    retired: true,
    rimStyle: 'architectural',
    palette: {
      deep: '#A8402F',
      deepInk: '#FFF7F2',
      line: '#F4CDB8',
      block: '#FDE9E2',
      ink: '#41180F',
      soft: '#7A4033',
      field: '#BC6E5B',
      cta: '#A8402F',
      ctaHover: '#BD5140',
      ctaInk: '#FFF7F2',
      deepCta: '#FFE3D3',
      deepCtaInk: '#41180F',
      paper: '#FFFBF8',
      paperInk: '#41180F',
      paperSoft: '#80493B',
      paperLine: '#F0CFC2',
      bow: '#E07F66',
      seal: '#C4674F',
    },
    wheel: ['#FFFBF8', '#FBDDD0', '#F0A58E', '#A8402F'],
    envelope: '#F0A58E',
  },
  {
    id: 'cherry-velvet',
    name: 'Тёмная вишня',
    subtitle: 'Вишнёвый бархат, орхидея и светлое золото',
    rimStyle: 'sculpted',
    palette: {
      deep: '#4E0F1E',
      deepInk: '#FFF1EC',
      line: '#E0BE8A',
      block: '#33060F',
      ink: '#FCEBE5',
      soft: '#E6C6C4',
      field: '#D9A9A0',
      cta: '#F0D3B4',
      ctaHover: '#F8E3CB',
      ctaInk: '#3A0A14',
      deepCta: '#F0D3B4',
      deepCtaInk: '#3A0A14',
      paper: '#FFF9F6',
      paperInk: '#3A0A14',
      paperSoft: '#74414B',
      paperLine: '#E9CFC8',
      bow: '#B0304A',
      seal: '#A8506A',
    },
    wheel: ['#FFF9F6', '#F3D9D0', '#B23A50', '#4E0F1E'],
    envelope: '#8E2238',
  },
  {
    id: 'mineral-fig',
    name: 'Обсидиан и шампань',
    subtitle: 'Чёрный атлас и шампань',
    rimStyle: 'sculpted',
    palette: {
      deep: '#17130F',
      deepInk: '#F3E6C9',
      line: '#D9BE84',
      block: '#1B1510',
      ink: '#F3E6C9',
      soft: '#D3C5A7',
      field: '#D9BE84',
      cta: '#D9BE84',
      ctaHover: '#E8D3A4',
      ctaInk: '#1D1712',
      deepCta: '#D9BE84',
      deepCtaInk: '#1D1712',
      paper: '#F6ECD6',
      paperInk: '#1D1712',
      paperSoft: '#574B38',
      paperLine: '#D8C49B',
      bow: '#9E814D',
      seal: '#A07F45',
    },
    wheel: ['#2C251D', '#3B3226', '#D9BE84', '#F3E6C9'],
    envelope: '#54432B',
  },
  {
    id: 'new-year-fir',
    name: 'Новогодняя хвоя',
    subtitle: 'Тёмная ель, клюква и праздничное золото',
    rimStyle: 'sculpted',
    palette: {
      deep: '#143B31',
      deepInk: '#FBF6EA',
      line: '#D9C48F',
      block: '#0D2C24',
      ink: '#FBF6EA',
      soft: '#D3DFD2',
      field: '#D9C48F',
      cta: '#E3CA91',
      ctaHover: '#F2DFAE',
      ctaInk: '#132D25',
      deepCta: '#E3CA91',
      deepCtaInk: '#132D25',
      paper: '#FFFBF0',
      paperInk: '#16302A',
      paperSoft: '#4A5A50',
      paperLine: '#DDCFAA',
      bow: '#A3293A',
      seal: '#A57839',
    },
    wheel: ['#FFFBF0', '#EFDDB4', '#8E3446', '#1E4A3D'],
    envelope: '#6E2333',
  },
  {
    id: 'midnight-ruby',
    name: 'Ночной рубин',
    subtitle: 'Почти чёрное бордо, алый шёлк и розовое золото',
    rimStyle: 'filigree',
    palette: darkPalette({
      deep: '#460B19',
      line: '#E5B494',
      block: '#1A050D',
      ink: '#FFF1E6',
      soft: '#EDCDC9',
      cta: '#F3C9AF',
      ctaHover: '#FFE0CB',
      ctaInk: '#300810',
      paper: '#FFF7F3',
      paperSoft: '#70404C',
      paperLine: '#E5C6BE',
      bow: '#8F0D27',
      seal: '#AA6350',
    }),
    wheel: ['#360813', '#711126', '#A12339', '#F5D5B9'],
    envelope: '#7A0E26',
  },
  {
    id: 'sapphire',
    name: 'Сапфировая ночь',
    subtitle: 'Ночной синий и холодное серебро',
    rimStyle: 'notches',
    palette: darkPalette({
      deep: '#142F59',
      line: '#BED4EB',
      block: '#080F24',
      ink: '#F0F6FF',
      soft: '#C5D7ED',
      cta: '#C6E1FF',
      ctaHover: '#DFEFFF',
      ctaInk: '#0D1C3A',
      paper: '#F8FAFF',
      paperSoft: '#415575',
      paperLine: '#CCD6E9',
      bow: '#355DA2',
      seal: '#6381AB',
    }),
    wheel: ['#F2F7FF', '#B2CCEA', '#395B92', '#152A50'],
    envelope: '#284981',
  },
  {
    id: 'amethyst',
    name: 'Аметист',
    subtitle: 'Ежевика, лиловая дымка и перламутр',
    rimStyle: 'pearls',
    palette: darkPalette({
      deep: '#432046',
      line: '#E4BEDB',
      block: '#1D0F26',
      ink: '#FFF3FE',
      soft: '#E4CEE7',
      cta: '#F1CBE6',
      ctaHover: '#FBE2F4',
      ctaInk: '#311231',
      paper: '#FFF9FE',
      paperSoft: '#67466A',
      paperLine: '#E4CEE3',
      bow: '#864C89',
      seal: '#A2638E',
    }),
    wheel: ['#FFF5FE', '#EAD1EA', '#BE91C4', '#572659'],
    envelope: '#794879',
  },
  {
    id: 'malachite',
    name: 'Малахит',
    subtitle: 'Холодный изумруд и мягкий свет латуни',
    rimStyle: 'brushed',
    palette: darkPalette({
      deep: '#07433F',
      line: '#E4CD91',
      block: '#041F22',
      ink: '#F2FFF8',
      soft: '#C9E5DA',
      cta: '#AAE4CC',
      ctaHover: '#C7F2E0',
      ctaInk: '#042625',
      paper: '#FAFFF9',
      paperSoft: '#355F58',
      paperLine: '#C8DFD6',
      bow: '#147263',
      seal: '#97733A',
    }),
    wheel: ['#0D3739', '#176259', '#9FD5BD', '#F9E7C3'],
    envelope: '#116658',
  },
  {
    id: 'coffee-amber',
    name: 'Кофе и янтарь',
    subtitle: 'Тёмный шоколад, карамель и тёплая медь',
    rimStyle: 'brushed',
    palette: darkPalette({
      deep: '#50291C',
      line: '#E7B073',
      block: '#24120D',
      ink: '#FFF2E0',
      soft: '#EDD6BF',
      cta: '#F6C389',
      ctaHover: '#FFD8AC',
      ctaInk: '#30180F',
      paper: '#FFF9F0',
      paperSoft: '#6B4838',
      paperLine: '#EAD3C2',
      bow: '#AF6134',
      seal: '#A86937',
    }),
    wheel: ['#FFF1DB', '#E1AB76', '#8D4931', '#422016'],
    envelope: '#995132',
  },
  {
    id: 'brandbook-olive',
    name: 'Архитектура Re’Me',
    subtitle: 'Прежняя тема, для новых акций не предлагается',
    rimStyle: 'architectural',
    retired: true,
    palette: {
      deep: '#1D3C32',
      deepInk: '#FBF6EA',
      line: '#D5C5A7',
      block: '#F6F3EC',
      ink: '#1D221F',
      soft: '#464C47',
      field: '#766E60',
      cta: '#1D3C32',
      ctaHover: '#132922',
      ctaInk: '#FFFFFF',
      deepCta: '#EEDCB3',
      deepCtaInk: '#18362D',
      paper: '#FCFAF5',
      paperInk: '#18362D',
      paperSoft: '#464C47',
      paperLine: '#D5C5A7',
      bow: '#8A734B',
      seal: '#9C7D48',
    },
    wheel: ['#FFFDF8', '#E8DEC4', '#C9B27B', '#1D3C32'],
    envelope: '#204035',
  },
  {
    id: 'warm-travertine',
    name: 'Тёплый травертин',
    subtitle: 'Прежняя тема, для новых акций не предлагается',
    rimStyle: 'architectural',
    retired: true,
    palette: {
      deep: '#5A4C33',
      deepInk: '#FBF6EA',
      line: '#D2C1A4',
      block: '#F2EBE0',
      ink: '#2E251B',
      soft: '#4C4032',
      field: '#766E60',
      cta: '#5A4C33',
      ctaHover: '#473B27',
      ctaInk: '#FFFFFF',
      deepCta: '#EFD8AC',
      deepCtaInk: '#352A1D',
      paper: '#FAF6EE',
      paperInk: '#352A1D',
      paperSoft: '#4C4032',
      paperLine: '#D2C1A4',
      bow: '#8A7048',
      seal: '#987A49',
    },
    wheel: ['#FDF9F1', '#E9DDC5', '#C4A878', '#5A4C33'],
    envelope: '#5E4D36',
  },
]

/** What the editor offers: every current theme, plus the retired one a campaign already uses. */
export function availablePresets(current?: string) {
  return CURATED_PRESETS.filter((preset) => !preset.retired || preset.id === current)
}

export const BRAND_SAFE_SWATCHES = [
  { hex: '#FAF7F2', name: 'Алебастр' },
  { hex: '#E9E2D2', name: 'Известняк' },
  { hex: '#D2C6A8', name: 'Песочный камень' },
  { hex: '#CFB87C', name: 'Матовое шампанское' },
  { hex: '#7B6F4B', name: 'Оливковая бронза' },
  { hex: '#5A5037', name: 'Глубокая олива' },
  { hex: '#43392E', name: 'Эспрессо' },
  { hex: '#4E5D4B', name: 'Шалфей' },
]

export function getPresetById(id: string | null | undefined): CuratedPreset {
  return CURATED_PRESETS.find((p) => p.id === id) ?? CURATED_PRESETS[0]!
}

export function formatRuNumber(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

/** Russian percent: decimal comma, at most one decimal, a non-breaking space before the sign. */
export function formatRuPercent(value: number | string): string {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return '—'
  const rounded = Math.round(n * 10) / 10
  return `${String(rounded).replace('.', ',')}\u00A0%`
}

/** Never present a rare prize as impossible, or a likely one as guaranteed. */
export function formatPrizeChance(value: number): string {
  if (value > 0 && value < 0.1) return '<0,1 %'
  if (value > 99.9 && value < 100) return '>99,9 %'
  return formatRuPercent(value)
}

export function formatPrizeHeading(nominal: string, title: string): string {
  if (!title) return nominal
  // A wedge may read “−10%” while its full title says “Скидка 10 %”.
  const percent = /^[−-]?(\d+(?:[.,]\d+)?)\s*%$/u.exec(nominal.trim())
  const repeated = percent
    ? Array.from(title.matchAll(/(\d+(?:[.,]\d+)?)\s*%/gu)).some((match) => match[1] === percent[1])
    : title.toLowerCase().includes(nominal.toLowerCase())
  return repeated ? title : `${nominal} — ${title}`
}

export function formatDateRangeCompact(start: string, end: string): string {
  const sParts = start.split('.')
  const eParts = end.split('.')
  const hasStart = sParts.length === 3
  const hasEnd = eParts.length === 3
  if (!hasStart && !hasEnd) return 'Даты не заданы'
  if (!hasStart) return `до ${end}`
  if (!hasEnd) return `с ${start}, без даты окончания`
  if (sParts[2] === eParts[2]) {
    return `${sParts[0]}.${sParts[1]} – ${end}`
  }
  return `${start} – ${end}`
}
