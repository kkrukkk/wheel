import type { CampaignEditorPayload, PrizePayload } from '../schemas/campaign'
import type { PublicCampaignDTO } from '../schemas/public'
import {
  formatRuNumber,
  type CampaignSectorView,
  type CampaignViewModel,
} from '../constants/presets'
import { prizeRest } from './typography'

/** Preserve a custom subtitle and any continuation of that same line in the full offer. */
export function prizeSubtitle(
  prize: Pick<CampaignSectorView, 'shortLabel' | 'serviceLine' | 'fullTitle'>
) {
  const title = prizeRest(prize.shortLabel, prize.fullTitle.trim())
  const line = prizeRest(prize.shortLabel, prize.serviceLine.trim())
  if (!line) return title
  if (
    title.toLowerCase().startsWith(line.toLowerCase()) &&
    /^[\s:,(—]/.test(title.slice(line.length))
  )
    return title
  return line
}

/** A custom wedge label can say only "Бонус". Preserve the actual value alongside it. */
export function benefitLabel(
  prize: Pick<PrizePayload, 'amountRub' | 'percent' | 'giftName'>,
  shortLabel: string
) {
  const value = prize.amountRub
    ? `${prize.amountRub.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ₽`
    : prize.percent
      ? `${prize.percent}%`
      : prize.giftName?.trim()
  const normalize = (label: string) => label.toLowerCase().replace(/[\s−-]/g, '')
  if (!value || normalize(value) === normalize(shortLabel)) return undefined
  return prize.amountRub || prize.percent ? `Скидка ${value}` : value
}

const squash = (text: string) => text.toLowerCase().replace(/[\s\u00a0]+/g, '')

/** The gift heading and its subtitle already name it: "Консультация" + "косметолога в подарок". */
function offerSays(
  prize: Partial<Pick<CampaignSectorView, 'shortLabel' | 'serviceLine' | 'fullTitle'>>,
  label: string
) {
  const { shortLabel, fullTitle, serviceLine = '' } = prize
  if (!shortLabel || !fullTitle) return false
  const offer = shortLabel + prizeSubtitle({ shortLabel, fullTitle, serviceLine })
  return [offer, fullTitle].some((text) => squash(text).includes(squash(label)))
}

/** Show specific service restrictions once, even if the subtitle already names them. */
export function prizeServices(
  prize: Pick<CampaignSectorView, 'eligibleServices' | 'shortLabel' | 'serviceLine' | 'fullTitle'>
) {
  const services = prize.eligibleServices.trim()
  if (!services || services === 'Процедуры клиники Re’Me' || offerSays(prize, services)) return ''
  return 'Услуги: ' + services
}

export function prizeLimits(
  prize: Pick<CampaignSectorView, 'minCheckRub' | 'maxDiscountRub' | 'benefitLabel'> &
    Partial<Pick<CampaignSectorView, 'shortLabel' | 'serviceLine' | 'fullTitle'>>
) {
  const limits: string[] = []
  if (prize.benefitLabel && !offerSays(prize, prize.benefitLabel)) limits.push(prize.benefitLabel)
  if (prize.minCheckRub) limits.push(`При чеке от ${formatRuNumber(prize.minCheckRub)} ₽`)
  if (prize.maxDiscountRub) limits.push(`Скидка до ${formatRuNumber(prize.maxDiscountRub)} ₽`)
  return limits
}

type Restrictions = Pick<
  CampaignViewModel,
  | 'giftMethod'
  | 'botPhoneRequired'
  | 'minAge'
  | 'singleUse'
  | 'transferability'
  | 'nonStackable'
  | 'patientEligibility'
  | 'stackableWithLoyalty'
>

/** Keep the desk and the delivery message in sync. */
export function certificateRestrictions(t: Restrictions, expires?: string) {
  return [
    String(t.minAge ?? 18) + '+',
    t.singleUse && 'Однократно',
    t.transferability === 'CODE_BOUND' && 'По персональному промокоду',
    t.transferability === 'PHONE_BOUND' &&
      (t.giftMethod === 'messengers' && t.botPhoneRequired === false
        ? 'По персональному промокоду'
        : 'По номеру телефона'),
    t.transferability === 'TRANSFERABLE' && 'Можно передать другому человеку',
    expires,
    t.nonStackable ? 'Не суммируется с акциями' : 'Суммируется с акциями',
    t.patientEligibility === 'NEW_ONLY' && 'Только для первого визита',
    t.patientEligibility === 'EXISTING_ONLY' && 'Только для повторного визита',
    t.stackableWithLoyalty !== undefined &&
      (t.stackableWithLoyalty ? 'Можно использовать бонусы' : 'Бонусы не применяются'),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** One explicit allowlist for the real campaign and the staff preview. */
export function publicTerms(legal: CampaignEditorPayload['legal']): PublicCampaignDTO['legal'] {
  return {
    pdnConsentUrl: legal.pdnConsentUrl,
    rulesUrl: legal.rulesUrl || '',
    organizerLegalLine: legal.organizerLegalLine,
    minAge: legal.minAge,
    singleUse: legal.singleUse,
    nonStackable: legal.nonStackable,
    stackableWithLoyalty: legal.stackableWithLoyalty,
    patientEligibility: legal.patientEligibility,
    transferability: legal.transferability,
    rulesSummaryText: legal.rulesSummaryText || '',
  }
}
