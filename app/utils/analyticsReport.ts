import type { AnalyticsResponse, JourneyCohort } from '~~/shared/domain/analytics'
import { formatMskDateRu, formatMskDateTimeRu } from '~~/shared/domain/msk'
import { formatRuNumber, formatRuPercent } from '~~/shared/constants/presets'

/** Online steps share the entries; clinic outcomes share the certificates issued to them. */
export function participationSteps(stats: AnalyticsResponse['kpis']) {
  return [
    { label: 'Уникальные входы', count: stats.views },
    { label: 'Участвовали', count: stats.wheelSpins },
    { label: 'Получили сертификат', count: stats.cohortIssued },
    { label: 'Перешли к записи', count: stats.sqnsClicks },
  ]
}

/** A guest may come to the clinic without booking online, so visits are not below bookings. */
export function clinicSteps(stats: AnalyticsResponse['kpis']) {
  return [
    { label: 'Записались', count: stats.bookings },
    { label: 'Пришли в клинику', count: stats.visits },
    { label: 'Погасили сертификат', count: stats.cohortRedeemed },
  ]
}

export const giftChannelNames = {
  phone: 'По телефону на сайте',
  telegram: 'Telegram',
  max: 'MAX',
} as const

export function modeName(mode: JourneyCohort['mode']) {
  return mode === 'form_first' ? 'Сначала форма' : 'Сначала подарок'
}

export const modeMeasures = [
  { label: 'Получили подарок', count: 'issued', base: 'entries' },
  { label: 'Погасили из выданных', count: 'redeemed', base: 'issued' },
  { label: 'Вторая попытка', count: 'respins', base: 'spins' },
  { label: 'Визит за 30 дней', count: 'visits30', base: 'mature' },
] as const

export function share(count: number, base: number) {
  return base ? formatRuPercent((count * 100) / base) : '—'
}

export function reportPeriod({ fromMs, toMs, asOfMs }: AnalyticsResponse['window']) {
  const to = toMs ?? asOfMs
  if (fromMs === null) return toMs === null ? 'Всё время' : 'По ' + formatMskDateRu(to)
  const start = formatMskDateRu(fromMs)
  const end = formatMskDateRu(to)
  return start === end || fromMs > to ? start : start + ' – ' + end
}

// Build from the same counts as the on-screen comparison. Never include people,
// prize codes, search terms or free-form attribution in a message for the team.
export function teamReport(data: AnalyticsResponse, scope: string) {
  const rows = ['Re’Me Clinic · ' + scope, reportPeriod(data.window) + ' · МСК']
  if (data.kpis.views) {
    rows.push('', 'По входам за период')
    for (const step of participationSteps(data.kpis)) {
      rows.push(step.label + ' — ' + formatRuNumber(step.count))
    }
    if (data.kpis.cohortIssued) {
      rows.push('', 'В клинике, из ' + formatRuNumber(data.kpis.cohortIssued) + ' выданных')
      for (const step of clinicSteps(data.kpis)) {
        rows.push(
          step.label +
            ' — ' +
            formatRuNumber(step.count) +
            ' (' +
            share(step.count, data.kpis.cohortIssued) +
            ')'
        )
      }
    }
  }
  if (data.untrackedEntries)
    rows.push('Открытия вне расчёта — ' + formatRuNumber(data.untrackedEntries))
  for (const c of data.cohorts) {
    rows.push('', modeName(c.mode))
    for (const m of modeMeasures) {
      if (c[m.base])
        rows.push(
          m.label +
            ' — ' +
            share(c[m.count], c[m.base]) +
            ' (' +
            formatRuNumber(c[m.count]) +
            ' из ' +
            formatRuNumber(c[m.base]) +
            ')'
        )
    }
    if (!c.mature) rows.push('Для оценки визитов ещё не прошло 30 дней.')
  }
  if (data.comparisons.length) {
    rows.push('', 'Сравнение первых экранов · только узкие экраны')
    for (const c of data.comparisons) {
      rows.push(
        `Версия ${c.revision} · ${modeName(c.mode)} · входов ${formatRuNumber(c.entries)}, выдач ${share(c.issued, c.entries)}, погашено из выданных ${share(c.redeemed, c.issued)}`
      )
    }
  }
  const bots = data.giftChannels.filter((c) => c.channel !== 'phone')
  if (bots.some((c) => c.issued || c.abandoned)) {
    rows.push('', 'Как получают подарок')
    for (const c of data.giftChannels) {
      rows.push(
        giftChannelNames[c.channel] +
          ' — выдано ' +
          formatRuNumber(c.issued) +
          ', погашено ' +
          formatRuNumber(c.redeemed) +
          (c.abandoned === null
            ? ''
            : ', получили ссылку и не забрали ' + formatRuNumber(c.abandoned))
      )
    }
  }
  rows.push(
    '',
    'Выдано за период — ' +
      formatRuNumber(data.kpis.issued) +
      ', из них погашено — ' +
      formatRuNumber(data.kpis.redeemed),
    'Погашено за период независимо от даты выдачи — ' + formatRuNumber(data.timeline.redeemedTotal),
    'Данные на ' + formatMskDateTimeRu(data.window.asOfMs)
  )
  return rows.join('\n')
}
