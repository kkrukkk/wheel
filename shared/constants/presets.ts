import type {
  CampaignStatus,
  EntitlementEffectiveStatus as EntitlementStatus,
  PrizeType,
} from './domain'
import type { WheelSectorDisplay } from '../domain/wheel'

export type { CampaignStatus, EntitlementStatus, PrizeType }

export const PRESET_IDS = [
  'brandbook-olive',
  'warm-travertine',
  'mineral-fig',
  'botanical-sage',
  'warm-terracotta',
  'new-year-fir',
] as const
export type PresetId = (typeof PRESET_IDS)[number]

export const WHEEL_RIM_STYLES = ['architectural', 'sculpted', 'medallion'] as const
export type WheelRimStyle = (typeof WHEEL_RIM_STYLES)[number]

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

interface CuratedPreset {
  id: PresetId
  name: string
  subtitle: string
  tone: 'light' | 'dark'
  accentColor: string
  swatches: [string, string, string]
  rimStyle: WheelRimStyle
  wedgePalette: string[]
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
  rimStyle: WheelRimStyle
  textMode?: 'auto' | 'tangential' | 'radial'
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
  pageLayout: 'form_first' | 'spin_first'
  headline: string
  ctaLabel: string
  resultHeadline: string
  resultDescription: string
  sqnsBookingUrl: string
  showLogo: boolean
  backgroundImagePath?: string | null
  backgroundOverlay?: boolean
  logoImagePath?: string | null
  pdnConsentUrl?: string
  previewDocuments?: { pdn: string; rules: string }

  customEndedHeadline?: string
  customEndedDescription?: string
  sectors: CampaignSectorView[]
  formFields: CampaignFormFieldView[]
}

export const CURATED_PRESETS: CuratedPreset[] = [
  {
    id: 'brandbook-olive',
    name: 'Архитектура Re’Me',
    subtitle: 'Тёплый фарфор, известняк и шёлк шампань',
    tone: 'light',
    accentColor: '#1D3C32',
    swatches: ['#F6F3EC', '#EDE2CA', '#24473B'],
    rimStyle: 'architectural',
    wedgePalette: ['#FAF7F0', '#24473B', '#EDE2CA', '#24473B', '#FAF7F0', '#24473B'],
  },
  {
    id: 'warm-travertine',
    name: 'Тёплый травертин',
    subtitle: 'Римский травертин, песчаник и тёмная бронза',
    tone: 'light',
    accentColor: '#5A4C33',
    swatches: ['#F2EBE0', '#6E5C40', '#E2D6C0'],
    rimStyle: 'sculpted',
    wedgePalette: ['#FAF6EE', '#6E5C40', '#E2D6C0', '#FAF6EE', '#6E5C40', '#E2D6C0'],
  },
  {
    id: 'mineral-fig',
    name: 'Обсидиан и шампань',
    subtitle: 'Ночной обсидиан, античная латунь и дымчатый кварц',
    tone: 'dark',
    accentColor: '#D2BA80',
    swatches: ['#1D1915', '#C8AE73', '#ECE3D3'],
    rimStyle: 'medallion',
    wedgePalette: ['#ECE3D3', '#5A4B37', '#C8AE73', '#ECE3D3', '#5A4B37', '#C8AE73'],
  },
  {
    id: 'botanical-sage',
    name: 'Ботанический шалфей',
    subtitle: 'Серебристый шалфей, гербарий и минеральная бумага',
    tone: 'light',
    accentColor: '#394F3E',
    swatches: ['#F2F4EE', '#465B4B', '#DFE5D8'],
    rimStyle: 'architectural',
    wedgePalette: ['#FAFBF8', '#465B4B', '#DFE5D8', '#FAFBF8', '#465B4B', '#DFE5D8'],
  },
  {
    id: 'warm-terracotta',
    name: 'Тёплая глина',
    subtitle: 'Матовая терракота, керамика и солнечный лён',
    tone: 'light',
    accentColor: '#7E4332',
    swatches: ['#F7F1EB', '#854B38', '#E7D5C4'],
    rimStyle: 'sculpted',
    wedgePalette: ['#FBF6F1', '#854B38', '#E7D5C4', '#FBF6F1', '#854B38', '#E7D5C4'],
  },
  {
    id: 'new-year-fir',
    name: 'Новогодняя хвоя',
    subtitle: 'Тёмная ель, клюква и матовое золото',
    tone: 'dark',
    accentColor: '#E3CA91',
    swatches: ['#12352C', '#843D4C', '#E3CA91'],
    rimStyle: 'medallion',
    wedgePalette: ['#FCF9EF', '#274B3E', '#F1E3C4', '#843D4C', '#FCF9EF', '#274B3E'],
  },
]

interface CertificatePalette {
  paperStart: string
  paperMid: string
  paperEnd: string
  sealStart: string
  sealMid: string
  sealEnd: string
  border: string
  ink: string
  mutedInk: string
  stubBg: string
  stubLabelInk: string
  stubCodeInk: string
  stubRuleInk: string
  notchBg: string
}

export const PRESET_CERTIFICATE_PALETTES: Record<PresetId, CertificatePalette> = {
  'brandbook-olive': {
    paperStart: '#F2EDE3',
    paperMid: '#FCFAF5',
    paperEnd: '#EAE1CF',
    sealStart: '#7C623D',
    sealMid: '#C0A671',
    sealEnd: '#7B603A',
    border: '#C8B899',
    ink: '#18362D',
    mutedInk: '#464C47',
    stubBg: '#1B3B31',
    stubLabelInk: '#EEDCB3',
    stubCodeInk: '#FCF9F2',
    stubRuleInk: '#DECAA2',
    notchBg: '#F6F3EC',
  },
  'warm-travertine': {
    paperStart: '#ECE3D4',
    paperMid: '#FAF6EE',
    paperEnd: '#E3D5BE',
    sealStart: '#7E6139',
    sealMid: '#BEA26D',
    sealEnd: '#795B34',
    border: '#C0AE8E',
    ink: '#352A1D',
    mutedInk: '#4C4032',
    stubBg: '#4C3F2B',
    stubLabelInk: '#EFD8AC',
    stubCodeInk: '#FCF7EE',
    stubRuleInk: '#DAC59C',
    notchBg: '#F2EBE0',
  },
  'mineral-fig': {
    paperStart: '#EDE5D7',
    paperMid: '#FAF6EF',
    paperEnd: '#E2D6C2',
    sealStart: '#7B5F36',
    sealMid: '#C8AE73',
    sealEnd: '#7A5E35',
    border: '#C4AD7F',
    ink: '#211C17',
    mutedInk: '#4A4136',
    stubBg: '#231E19',
    stubLabelInk: '#DEC790',
    stubCodeInk: '#FAF5EB',
    stubRuleInk: '#C9B282',
    notchBg: '#1D1915',
  },
  'botanical-sage': {
    paperStart: '#EAECE5',
    paperMid: '#FAFBF7',
    paperEnd: '#DFE4D7',
    sealStart: '#5E6C56',
    sealMid: '#9EA891',
    sealEnd: '#5A6752',
    border: '#BDC4B3',
    ink: '#233226',
    mutedInk: '#445044',
    stubBg: '#324637',
    stubLabelInk: '#E3EAD7',
    stubCodeInk: '#F7FAF3',
    stubRuleInk: '#C5CEB8',
    notchBg: '#F2F4EE',
  },
  'warm-terracotta': {
    paperStart: '#F1E6DC',
    paperMid: '#FBF7F2',
    paperEnd: '#E7D5C6',
    sealStart: '#8B513E',
    sealMid: '#C8927B',
    sealEnd: '#854B38',
    border: '#C9AA98',
    ink: '#3C2720',
    mutedInk: '#5E493F',
    stubBg: '#633C30',
    stubLabelInk: '#F4D5BD',
    stubCodeInk: '#FDF6F0',
    stubRuleInk: '#DFBFA8',
    notchBg: '#F7F1EB',
  },
  'new-year-fir': {
    paperStart: '#F0E8DC',
    paperMid: '#FBF8F0',
    paperEnd: '#E9DDC6',
    sealStart: '#846037',
    sealMid: '#C4A569',
    sealEnd: '#85653C',
    border: '#BDA47B',
    ink: '#183D33',
    mutedInk: '#484338',
    stubBg: '#1A4236',
    stubLabelInk: '#EED298',
    stubCodeInk: '#FFFDF8',
    stubRuleInk: '#E6D6B9',
    notchBg: '#12352C',
  },
}

export const BRAND_SAFE_SWATCHES = [
  { hex: '#FFFFFF', name: 'Белый' },
  { hex: '#FAF7F2', name: 'Алебастр' },
  { hex: '#E9E2D2', name: 'Известняк' },
  { hex: '#E8DFCF', name: 'Тёплый шёлк' },
  { hex: '#D2C6A8', name: 'Песочный камень' },
  { hex: '#CFB87C', name: 'Матовое шампанское' },
  { hex: '#7B6F4B', name: 'Оливковая бронза' },
  { hex: '#6E5E45', name: 'Бронзовая умбра' },
  { hex: '#5A5037', name: 'Глубокая олива' },
  { hex: '#43392E', name: 'Эспрессо' },
  { hex: '#2B2622', name: 'Графит' },
  { hex: '#4E5D4B', name: 'Шалфей' },
]

export function getPresetById(id: string): CuratedPreset {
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
