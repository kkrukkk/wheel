import type { SqliteClient } from '../db/client'
import type { LeadListItemDTO } from '../../shared/schemas/admin'
import { leadsForExport, type LeadQueryFilters } from './leads-query'
import { formatEntitlementStatusRu } from '../../shared/domain/entitlement-state'
import type { FollowUpStatus } from '../../shared/constants/domain'
import { FOLLOW_UP_STATUS_LABELS } from '../../shared/domain/follow-up'

export function exportLeads(sqlite: SqliteClient, q: LeadQueryFilters) {
  const headers = [
    'ID заявки',
    'Акция',
    'Имя',
    'Телефон',
    'Email',
    'Мессенджер',
    'Подарок (номинал)',
    'Подарок (описание)',
    'Промокод',
    'Тип кода',
    'Статус сертификата',
    'Этап обработки',
    'Выдан (МСК)',
    'Действует до (МСК)',
    'Погашен (МСК)',
    'Кем погашен',
    'Источник (utm_source)',
    'Кампания (utm_campaign)',
    'Комментарий',
    'Категория',
    'Оценка, ₽',
    'Свыше 4 000 ₽',
  ]

  const { items, filtered } = leadsForExport(sqlite, q)
  return { headers, rows: exportRows(items), filtered }
}

// Consume the SQLite cursor once while formatting, without a second table of raw values.
function* exportRows(items: Iterable<LeadListItemDTO>) {
  for (const item of items)
    yield [
      item.opaqueId,
      item.campaignName,
      item.customerName,
      item.canonicalPhone || '—',
      item.email,
      item.messenger,
      item.prizeNominal,
      item.prizeTitle,
      item.code,
      item.codeMode === 'STATIC' ? 'Общий' : 'Индивидуальный',
      formatEntitlementStatusRu(item.status).label,
      FOLLOW_UP_STATUS_LABELS[item.followUpStatus as FollowUpStatus] ?? item.followUpStatus,
      item.issuedAtMsk,
      item.expiresAtMsk,
      item.redeemedAtMsk || '',
      item.redeemedBy || '',
      item.utmSource,
      item.utmCampaign,
      item.staffNote,
      item.benefitKind === 'GIFT'
        ? 'Подарок'
        : item.benefitKind === 'PROMO_PRIZE'
          ? 'Рекламный приз'
          : 'Скидка',
      item.valuationRub === null ? '' : String(item.valuationRub),
      item.benefitKind === 'DISCOUNT'
        ? ''
        : item.valuationRub === null
          ? 'Нет оценки'
          : item.valuationRub > 4000
            ? 'Да'
            : 'Нет',
    ]
}
