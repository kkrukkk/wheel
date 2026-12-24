import { PRIZE_HOLD_MS } from '~~/shared/constants/domain'
import type { HeldPrize } from '~~/shared/schemas/public'
import { benefitLabel, publicTerms } from '~~/shared/domain/public-terms'
import { isSectorDepleted, resolveVisibleWheelSectors } from '~~/shared/domain/wheel'
import type { CampaignViewModel } from '~~/shared/constants/presets'
import { sectorBenefit, type CampaignEditorPayload } from '~~/shared/schemas/campaign'
import { buildSqnsBookingUrl } from '~~/shared/domain/sqns'
import { effectiveValidity, inviteEvent } from '~~/shared/domain/invite'
import { suitableGift } from '~~/shared/domain/quiz'
import { sectorKey } from './editorControls'
import {
  formatValidityRu,
  formatMskDateYmd,
  formatMskDateYmdLongRu,
  issuanceEndMs,
  mskDateEndInclusiveMs,
  formatCampaignCountdownMsk,
} from '~~/shared/domain/msk'

export function editorIssuanceEndMs(d: CampaignEditorPayload) {
  return issuanceEndMs(
    d.endsAtDate ? mskDateEndInclusiveMs(d.endsAtDate) : null,
    effectiveValidity(d, inviteEvent(d.appearance))
  )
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
      quizAnswers: s.quizAnswers,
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
  const event = inviteEvent(d.appearance)
  const expiresDisplay = formatValidityRu(effectiveValidity(d, event))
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
    showCountdown: Boolean(
      d.showCountdown && endsAtMs && !(event && formatMskDateYmd(endsAtMs) === event.date)
    ),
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
    event,
    /** The link for a friend stands on a used certificate while the campaign gives gifts. */
    open: true,
    quiz: d.appearance.mechanic === 'quiz' ? d.appearance.quiz : undefined,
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
  previous: HeldPrize | null = null,
  answers: readonly string[] = []
): HeldPrize | null {
  const all = campaign.sectors.filter((s) => !s.isDepleted && (s.probabilityPct ?? 0) > 0)
  const candidates = all.filter((s) => s.id !== previous?.winningSectorId)
  if (previous && (previous.respun || !candidates.length)) return { ...previous, canRespin: false }
  if (!candidates.length) return null
  const total = candidates.reduce((acc, s) => acc + (s.probabilityPct ?? 0), 0)
  let roll = Math.random() * total
  // The toolbar shows a result without the questions: it answers them at random.
  const chosen = answers.length
    ? answers
    : campaign.quiz?.flatMap(({ answers: list }) =>
        list.length ? [list[Math.floor(Math.random() * list.length)]!.id] : []
      )
  const winner =
    (chosen && suitableGift(candidates, chosen)) ??
    candidates.find((s) => {
      roll -= s.probabilityPct ?? 0
      return roll < 0
    }) ??
    candidates.at(-1)!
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
  if (appearance.mechanic === 'quiz') return 'Сначала вопросы'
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
