import { formatMskDateTimeRu } from './msk'

export function normalizeTelegramChatIds(ids: string[]): string[] {
  return [...new Set(ids.map((id) => id.trim().toLowerCase()).filter(Boolean))]
}

/** Only offer details and a staff-only link. No contact, code or attribution inputs. */
export function formatLeadWonTelegramText(params: {
  campaignName: string
  prizeTitle: string
  shortLabel: string
  issuedAtMs: number
  leadOpaqueId: string
  appOrigin: string
}): string {
  const lines = [
    'Новый сертификат Re’Me Clinic',
    '',
    `Акция: ${params.campaignName}`,
    `Подарок: ${params.shortLabel} — ${params.prizeTitle}`,
    `Время: ${formatMskDateTimeRu(params.issuedAtMs)}`,
  ]

  const base = params.appOrigin.replace(/\/$/, '')
  lines.push('', `Карточка заявки: ${base}/admin/leads/${params.leadOpaqueId}`)
  return lines.join('\n')
}
