import { giftLabels, type GiftMethod } from './gift-delivery'
import { headerStyleLabels, type HeaderStyle } from '../constants/presets'
import { formatMskDateYmdToRu } from './msk'
import { wheelTextModeLabels, type WheelTextMode } from './wheel'
import { eventDayLabel, inviteEvent } from './invite'
import type { CampaignEditorPayload, SectorEditorInput } from '../schemas/campaign'

// Server-managed fields have no bearing on the offer a marketer is reviewing.
function fingerprint(value: unknown) {
  return JSON.stringify(value, (key, item) => {
    if (key === 'issuedCount' || key === 'editRevision') return undefined
    if (item === null || item === undefined || item === '') return undefined
    if (typeof item === 'object' && !Array.isArray(item))
      return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
    return item
  })
}

function giftLabel(gift: Omit<SectorEditorInput, 'colorHex'>) {
  const cap = gift.stockCap === null ? 'без лимита' : 'лимит ' + gift.stockCap
  return [
    gift.shortLabel,
    cap,
    'вес ' + gift.weight,
    gift.featured ? 'акцент' : '',
    gift.status === 'ARCHIVED' ? 'в архиве' : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export function campaignChanges(before: CampaignEditorPayload, after: CampaignEditorPayload) {
  const changes: Array<{ label: string; from?: string; to?: string; artwork?: boolean }> = []
  const compare = (label: string, from: unknown, to: unknown, named?: (v: string) => string) => {
    if (fingerprint(from) === fingerprint(to)) return
    const value = (v: unknown) => {
      if (v === undefined || v === null || v === '') return 'не задано'
      if (typeof v === 'boolean') return v ? 'да' : 'нет'
      if (typeof v === 'object') return undefined
      return named?.(String(v)) ?? String(v)
    }
    changes.push({ label, from: value(from), to: value(to) })
  }
  const split = ({
    name,
    slug,
    startsAtDate,
    endsAtDate,
    appearance: {
      mechanic,
      pageLayout,
      giftMethod,
      botPhoneRequired,
      compareLayouts,
      allowRespin,
      headline,
      ctaLabel,
      textMode,
      headerStyle,
      showLogo,
      rimStyle,
      backgroundImagePath,
      event,
      quiz,
      // Saved by earlier versions, drawn by none.
      backgroundOverlay: _backgroundOverlay,
      accentColor: _accentColor,
      ...branding
    },
    themePreset,
    form,
    result,
    legal,
    sectors,
    ...rules
  }: CampaignEditorPayload) => ({
    name,
    slug,
    startsAtDate,
    endsAtDate,
    pageLayout,
    giftMethod,
    botPhoneRequired,
    compareLayouts,
    allowRespin,
    headline,
    ctaLabel,
    event: inviteEvent({ mechanic, event }),
    quiz: mechanic === 'quiz' ? quiz : undefined,
    textMode,
    headerStyle,
    showLogo,
    branding,
    artwork: {
      mechanic,
      themePreset,
      rimStyle,
      backgroundImagePath,
      colors: sectors.map((sector) => sector.colorHex),
    },
    form,
    result,
    legal,
    // A palette change is one visual comparison, not a change to every offer.
    sectors: sectors.map(({ colorHex: _color, ...gift }) => gift),
    rules,
  })
  const a = split(before),
    b = split(after)
  compare('Название', a.name, b.name)
  compare('Адрес', a.slug, b.slug)
  compare('Начало', a.startsAtDate, b.startsAtDate, formatMskDateYmdToRu)
  compare('Окончание', a.endsAtDate, b.endsAtDate, formatMskDateYmdToRu)
  const eventText = (e: typeof a.event) => e && `${eventDayLabel(e)} · ${e.place}`
  compare('Мероприятие', eventText(a.event), eventText(b.event))
  compare('Вопросы подбора', a.quiz, b.quiz)
  compare('Заголовок', a.headline, b.headline)
  compare('Порядок участия', a.pageLayout, b.pageLayout, (v) =>
    v === 'spin_first' ? 'сначала подарок' : 'сначала телефон'
  )
  compare('Получение подарка', a.giftMethod, b.giftMethod, (v) => giftLabels[v as GiftMethod])
  compare('Запрос номера в боте', a.botPhoneRequired, b.botPhoneRequired)
  compare('Сравнение первых экранов', a.compareLayouts, b.compareLayouts)
  compare('Дополнительная попытка', a.allowRespin, b.allowRespin)
  compare('Правила выдачи и сроки', a.rules, b.rules)
  if (fingerprint(a.artwork) !== fingerprint(b.artwork)) {
    changes.push({
      label: b.artwork.mechanic === 'wheel' ? 'Колесо и фон' : 'Механика и фон',
      artwork: true,
    })
  }
  compare('Текст кнопки', a.ctaLabel, b.ctaLabel)
  compare('Заливка шапки', a.headerStyle, b.headerStyle, (v) => headerStyleLabels[v as HeaderStyle])
  compare('Подписи на колесе', a.textMode, b.textMode, (v) =>
    wheelTextModeLabels[v as WheelTextMode].toLowerCase()
  )
  compare('Показывать логотип', a.showLogo, b.showLogo)
  compare('Обложка ссылки и логотип', a.branding, b.branding)
  compare('Контактные данные', a.form, b.form)
  compare('Организатор, условия и документы', a.legal, b.legal)
  compare('Сертификат и запись', a.result, b.result)
  const previous = new Map(a.sectors.map((s, i) => [s.id ?? i, s]))
  b.sectors.forEach((sector, i) => {
    const old = previous.get(sector.id ?? i)
    previous.delete(sector.id ?? i)
    if (fingerprint(old) === fingerprint(sector)) return
    const from = old && giftLabel(old),
      to = giftLabel(sector)
    changes.push({
      label: (old ? 'Подарок ' : 'Новый подарок ') + (i + 1) + ' · ' + sector.fullTitle,
      from: from === to ? undefined : from,
      to: from === to ? undefined : to,
    })
  })
  for (const s of previous.values()) changes.push({ label: 'Убран подарок «' + s.shortLabel + '»' })
  if (b.sectors.length === a.sectors.length && b.sectors.some((s, i) => s.id !== a.sectors[i]?.id))
    changes.push({ label: 'Состав или порядок секторов' })
  return changes
}
