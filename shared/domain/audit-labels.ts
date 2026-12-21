import type { CampaignStatus } from '../constants/domain'

const CYR_TO_LAT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
}

export function suggestSlugFromName(name: string): string {
  const lower = name.trim().toLowerCase()
  let out = ''
  for (const ch of lower) {
    if (ch in CYR_TO_LAT) {
      out += CYR_TO_LAT[ch]
    } else if (/[a-z0-9]/.test(ch)) {
      out += ch
    } else if (/[\s\-_./]+/.test(ch)) {
      out += '-'
    }
  }
  const cleaned = out.replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 48).replace(/-$/g, '')

  if (cleaned.length >= 3) return cleaned
  return `aktsiya-${Date.now().toString(36).slice(-4)}`
}

const AUDIT_CATEGORY_LABELS: Record<string, string> = {
  CONFIG: 'Настройки',
  ENTITLEMENT: 'Сертификат',
  ACCESS: 'Данные',
  AUTH: 'Доступ',
}

const AUDIT_ACTION_LABELS: Record<string, string> = {
  SEED_BOOTSTRAP: 'Начальная настройка базы',
  CAMPAIGN_CREATE: 'Создание акции',
  CAMPAIGN_UPDATE_DRAFT: 'Сохранение черновика акции',
  CAMPAIGN_SAVE_DRAFT: 'Сохранение черновика акции',
  CAMPAIGN_DRAFT_SAVE: 'Сохранение черновика акции',
  CAMPAIGN_SAVE: 'Сохранение акции',
  CAMPAIGN_DISCARD_DRAFT: 'Сброс черновика правок',
  CAMPAIGN_DRAFT_DISCARD: 'Сброс черновика правок',
  CAMPAIGN_PUBLISH: 'Публикация акции',
  CAMPAIGN_UPDATE_LIVE: 'Обновление активной акции',
  CAMPAIGN_PAUSE: 'Пауза акции',
  CAMPAIGN_RESUME: 'Возобновление акции',
  CAMPAIGN_END: 'Завершение акции',
  CAMPAIGN_CLONE: 'Дублирование акции',
  CAMPAIGN_ARCHIVE: 'Перенос акции в архив',
  CAMPAIGN_UNARCHIVE: 'Восстановление из архива',
  MEDIA_UPLOAD: 'Загрузка изображения',
  SETTINGS_UPDATE: 'Изменение настроек клиники',
  TELEGRAM_TEST: 'Проверка уведомлений Telegram',
  TELEGRAM_RETRY: 'Повтор отправки в Telegram',
  ISSUED: 'Выдача сертификата',
  ENTITLEMENT_ISSUED: 'Выдача сертификата',
  REDEEM: 'Погашение сертификата',
  REDEEMED: 'Погашение сертификата',
  ENTITLEMENT_REDEEM: 'Погашение сертификата',
  UNREDEEM: 'Отмена погашения',
  RESTORE_UNREDEEMED: 'Восстановлена отмена погашения',
  RESTORE_RIGHT_RETAINED: 'Сохранён статус отсутствующего в копии сертификата',
  RESTORE_EXTENDED: 'Восстановлено продление сертификата',
  RESTORE_RECONCILED: 'Сверка сертификата после восстановления копии',
  RESTORE_PAUSED: 'Акция приостановлена после восстановления копии',
  UNREDEEMED: 'Отмена погашения',
  ENTITLEMENT_UNREDEEM: 'Отмена погашения',
  EXTEND: 'Продление срока действия',
  EXTENDED: 'Продление срока действия',
  ENTITLEMENT_EXTEND: 'Продление срока действия',
  VOID: 'Аннулирование сертификата',
  VOIDED: 'Аннулирование сертификата',
  ENTITLEMENT_VOID: 'Аннулирование сертификата',
  FOLLOWUP_UPDATE: 'Обновление этапа работы с заявкой',
  LEAD_FOLLOWUP_UPDATE: 'Обновление этапа работы с заявкой',
  REDEEM_LOOKUP_OPEN: 'Открытие карточки сертификата на ресепшене',
  // Kept for history: the reminder-call queue was removed, its old entries still need a name.
  LEAD_FOLLOWUP_PHONE: 'Открытие телефона для звонка',
  LEAD_FOLLOWUP_OUTCOME: 'Итог звонка-напоминания',
  FOLLOWUP_QUEUE_VIEW: 'Просмотр очереди «Сгорают»',
  MARKETING_CONSENT_GIVEN: 'Участник включил напоминания',
  MARKETING_CONSENT_WITHDRAWN: 'Участник отключил напоминания',
  EXPORT_CSV: 'Выгрузка заявок (CSV)',
  EXPORT_XLSX: 'Выгрузка заявок (Excel)',
  DSAR_ERASE: 'Удаление персональных данных',
  DSAR_ERASE_RETAINED: 'Сохранена отметка об удалении данных при восстановлении',
  DSAR_ERASE_BY_PHONE: 'Удаление данных по номеру телефона',
  LOGIN_CREDENTIALS_OK: 'Вход в кабинет',
  LOGIN_FAILED: 'Неудачная попытка входа',
  LOGOUT: 'Выход из кабинета',
  STAFF_CREATE: 'Добавление сотрудника',
  STAFF_UPDATE: 'Изменение данных сотрудника',
  STAFF_DISABLE: 'Отключение доступа сотрудника',
}

const ENTITY_TYPE_LABELS: Record<string, string> = {
  campaign: 'Акция',
  entitlement: 'Сертификат',
  lead: 'Заявка',
  leads: 'Заявки',
  user: 'Сотрудник',
  clinic_settings: 'Настройки клиники',
  followup_queue: 'Очередь напоминаний',
  media: 'Изображение',
  auth: 'Вход',
}

export function formatAuditCategoryRu(category: string): string {
  return AUDIT_CATEGORY_LABELS[category] || category
}

export function formatAuditActionRu(action: string): string {
  return AUDIT_ACTION_LABELS[action] || action
}

export function formatAuditEntityRu(entityType: string): string {
  return ENTITY_TYPE_LABELS[entityType] || entityType
}

export function formatTelegramDeliveryStatusRu(status: string): {
  label: string
  tone: 'success' | 'danger' | 'warning' | 'neutral'
} {
  switch (status) {
    case 'SENT':
      return { label: 'Доставлено', tone: 'success' }
    case 'FAILED':
      return { label: 'Ошибка доставки', tone: 'danger' }
    case 'PENDING':
      return { label: 'В очереди', tone: 'warning' }
    case 'CANCELLED':
      return { label: 'Отменено', tone: 'neutral' }
    default:
      return { label: '—', tone: 'neutral' }
  }
}

export function formatCampaignStatusRu(status: CampaignStatus): {
  label: string
  tone: 'success' | 'warning' | 'neutral'
} {
  switch (status) {
    case 'ACTIVE':
      return { label: 'Активна', tone: 'success' }
    case 'PAUSED':
      return { label: 'На паузе', tone: 'warning' }
    case 'ENDED':
      return { label: 'Завершена', tone: 'neutral' }
    default:
      return { label: 'Черновик', tone: 'neutral' }
  }
}

export function formatDeviceTypeRu(device: string | undefined | null): string {
  switch (device) {
    case 'mobile':
      return 'Смартфон'
    case 'tablet':
      return 'Планшет'
    case 'desktop':
      return 'Компьютер'
    default:
      return device || '—'
  }
}
