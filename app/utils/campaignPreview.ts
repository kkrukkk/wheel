import { PRIZE_HOLD_MS } from '~~/shared/constants/domain'
import type { HeldPrize } from '~~/shared/schemas/public'
import { benefitLabel, publicTerms } from '~~/shared/domain/public-terms'
import { isSectorDepleted, resolveVisibleWheelSectors } from '~~/shared/domain/wheel'
import type { CampaignViewModel } from '~~/shared/constants/presets'
import { sectorBenefit, type CampaignEditorPayload } from '~~/shared/schemas/campaign'
import { buildSqnsBookingUrl } from '~~/shared/domain/sqns'
import { sectorKey } from './editorControls'
import {
  formatValidityRu,
  formatMskDateYmdLongRu,
  issuanceEndMs,
  mskDateEndInclusiveMs,
  formatCampaignCountdownMsk,
} from '~~/shared/domain/msk'

export function editorIssuanceEndMs(d: CampaignEditorPayload) {
  return issuanceEndMs(d.endsAtDate ? mskDateEndInclusiveMs(d.endsAtDate) : null, d)
}

export function campaignPreviewSectors(d: CampaignEditorPayload, simulateDepleted = false) {
  const active = d.sectors.filter((s) => s.status === 'ACTIVE')
  const example = simulateDepleted ? active.findLast((s) => !isSectorDepleted(s)) : undefined

  return resolveVisibleWheelSectors(
    active.map((s) => ({
      id: sectorKey(s),
      shortLabel: s.shortLabel,
      benefitLabel: benefitLabel(sectorBenefit(s), s.shortLabel),
      featured: s.featured,
      shortSublabel: s.shortSublabel,
      fullTitle: s.fullTitle,
      serviceLine: s.serviceLine || s.fullTitle,
      colorHex: s.colorHex,
      iconPath: s.iconPath,
      weight: s.weight,
      stockCap: s === example ? s.issuedCount : s.stockCap,
      issuedCount: s.issuedCount,
      maxDiscountRub: s.maxDiscountRub,
      status: s.status,
      codeMode: s.codeMode,
      minCheckRub: s.minCheckRub ?? null,
      eligibleServices: s.eligibleServices || 'Процедуры клиники Re’Me',
      resultHeadlineOverride: s.resultHeadlineOverride || undefined,
      resultDescriptionOverride: s.resultDescriptionOverride || undefined,
      resultImagePath: s.resultImagePath,
      bookingLabel: s.bookingLabel,
      sqnsUrlOverride: s.sqnsUrlOverride
        ? buildSqnsBookingUrl(s.sqnsUrlOverride, d.slug)
        : undefined,
    })),
    d.exhaustedSectorMode
  )
}

export function campaignPreview(
  d: CampaignEditorPayload,
  id: string,
  status: CampaignViewModel['status'],
  sectors = campaignPreviewSectors(d)
): CampaignViewModel {
  const expiresDisplay = formatValidityRu(d)
  const endsAtMs = editorIssuanceEndMs(d)
  return {
    id: id,
    slug: d.slug,
    name: d.name,
    status: status,
    startsAtLabel: d.startsAtDate ? formatMskDateYmdLongRu(d.startsAtDate) : 'Открыта',
    // The same words the public page puts in its header.
    countdownLabel: endsAtMs ? formatCampaignCountdownMsk(endsAtMs) : 'Акция открыта',
    expiresDisplay,
    showCountdown: Boolean(d.showCountdown && endsAtMs),
    exhaustedMode: d.exhaustedSectorMode,
    presetId: d.themePreset,
    mechanic: d.appearance.mechanic,
    textMode: d.appearance.textMode,
    headerStyle: d.appearance.headerStyle,
    rimStyle: d.appearance.rimStyle,
    ...publicTerms(d.legal),
    previewDocuments: { pdn: d.legal.pdnDocument, rules: d.legal.rulesDocument },
    giftMethod: d.appearance.giftMethod,
    botPhoneRequired: d.appearance.botPhoneRequired,
    allowRespin: d.appearance.allowRespin,
    pageLayout: d.appearance.pageLayout,
    headline: d.appearance.headline,
    ctaLabel: d.appearance.ctaLabel,
    resultHeadline: d.result.resultHeadline,
    resultDescription: d.result.resultDescription,
    sqnsBookingUrl: buildSqnsBookingUrl(d.result.sqnsBookingUrl, d.slug),
    showLogo: d.appearance.showLogo,
    backgroundImagePath: d.appearance.backgroundImagePath ?? null,
    logoImagePath: d.appearance.logoImagePath ?? null,
    customEndedHeadline: d.result.customEndedHeadline,
    customEndedDescription: d.result.customEndedDescription,
    sectors,
    formFields: d.form.fields,
  }
}

/** Preview-only test draw (never used for real patient draws — INV-1.1 / INV-10.2) */
function simulatePrize(
  campaign: CampaignViewModel,
  previous: HeldPrize | null = null
): HeldPrize | null {
  const all = campaign.sectors.filter((s) => !s.isDepleted && (s.probabilityPct ?? 0) > 0)
  const candidates = all.filter((s) => s.id !== previous?.winningSectorId)
  if (previous && (previous.respun || !candidates.length)) return { ...previous, canRespin: false }
  if (!candidates.length) return null
  const total = candidates.reduce((acc, s) => acc + (s.probabilityPct ?? 0), 0)
  let roll = Math.random() * total
  const winner =
    candidates.find((s) => {
      roll -= s.probabilityPct ?? 0
      return roll < 0
    }) ?? candidates.at(-1)!
  return {
    winningSectorId: winner.id,
    landingOffsetRatio: 0.5,
    firstPrize: previous
      ? {
          winningSectorId: previous.winningSectorId,
          landingOffsetRatio: previous.landingOffsetRatio,
        }
      : undefined,
    respun: !!previous,
    expiresAtMs: previous?.expiresAtMs ?? Date.now() + PRIZE_HOLD_MS,
    canRespin: !!campaign.allowRespin && !previous && candidates.length > 1,
  }
}

export const previewDraw = { code: 'TEST-0000', simulatePrize }

/** The first screen a guest gets, as staff read it before publishing. */
export function firstScreenLabel(appearance: {
  compareLayouts?: boolean
  mechanic?: string
  pageLayout?: string
}): string {
  if (appearance.compareLayouts) return 'Сравнение первых экранов 50/50'
  if (appearance.pageLayout !== 'spin_first') return 'Сначала форма'
  switch (appearance.mechanic) {
    case 'wheel':
      return 'Сначала колесо'
    case 'scratch':
      return 'Сначала скретч-карта'
    case 'envelope':
      return 'Сначала конверт'
    default:
      return 'Сначала подарок'
  }
}
