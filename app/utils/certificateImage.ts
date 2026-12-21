import { display, sans, paintWordmark, wrapText, toPng } from './printArtwork'
import { typo } from '~~/shared/domain/typography'
import { prizeLimits, prizeSubtitle, prizeServices } from '~~/shared/domain/public-terms'
import { paintSeal } from './certificateSeal'
import { PRESET_CERTIFICATE_PALETTES, type PresetId } from '~~/shared/constants/presets'
import type { EntitlementViewDTO } from '~~/shared/schemas/public'

type Voucher = Pick<
  EntitlementViewDTO,
  | 'resultHeadline'
  | 'eligibleServices'
  | 'shortLabel'
  | 'serviceLine'
  | 'fullTitle'
  | 'expiresAtMskLabel'
  | 'code'
  | 'codeMode'
  | 'minCheckRub'
  | 'maxDiscountRub'
  | 'benefitLabel'
>

const mono = '"IBM Plex Mono", monospace'
const width = 1080
const inset = 94
const available = width - inset * 2

/** A local keepsake. No URL, customer details, tracking data or recovery token. */
export async function certificateImage(
  voucher: Voucher,
  presetId: PresetId,
  clinicPhone: string,
  sample = false
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = width
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  const { shortLabel, code, expiresAtMskLabel } = voucher
  const service = prizeSubtitle(voucher)
  await Promise.allSettled([
    document.fonts.load('290 100px ' + display, shortLabel),
    document.fonts.load('400 44px ' + sans, service),
    document.fonts.load('600 76px ' + mono, code),
  ])
  ctx.font = '400 32px ' + sans
  const heading = wrapText(
    ctx,
    sample ? 'Образец сертификата' : voucher.resultHeadline,
    available - 250
  )
  const extra = Math.max(0, heading.length - 1) * 42
  ctx.font = '400 44px ' + sans
  const lines = wrapText(ctx, service, available)
  const facts = [...prizeLimits(voucher), prizeServices(voucher), 'Действует ' + expiresAtMskLabel]
  if (voucher.codeMode === 'STATIC') facts.push('При визите назовите номер телефона.')
  ctx.font = '400 34px ' + sans
  const terms = facts.filter(Boolean).flatMap((text) => wrapText(ctx, text, available))
  const divider = extra + Math.max(635, 500 + lines.length * 56)
  const stubY = Math.max(892, divider + terms.length * 48 + 100)
  canvas.height = stubY + 458

  const palette =
    PRESET_CERTIFICATE_PALETTES[presetId] ?? PRESET_CERTIFICATE_PALETTES['brandbook-olive']
  const paper = ctx.createLinearGradient(0, 0, width, stubY)
  paper.addColorStop(0, palette.paperStart)
  paper.addColorStop(0.56, palette.paperMid)
  paper.addColorStop(1, palette.paperEnd)
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, width, canvas.height)
  const gold = ctx.createLinearGradient(740, 72, 963, 260)
  gold.addColorStop(0, palette.sealStart)
  gold.addColorStop(0.55, palette.sealMid)
  gold.addColorStop(1, palette.sealEnd)
  paintSeal(ctx, 876, 182, 230, gold)
  ctx.fillStyle = palette.stubBg
  ctx.fillRect(0, stubY, width, canvas.height - stubY)
  ctx.strokeStyle = palette.border
  ctx.lineWidth = 2
  ctx.strokeRect(32, 32, width - 64, canvas.height - 64)
  paintWordmark(ctx, inset, 96, 250, palette.ink)
  ctx.fillStyle = palette.mutedInk
  ctx.font = '400 32px ' + sans
  heading.forEach((line, i) => ctx.fillText(line, inset, 280 + 42 * i))
  ctx.fillStyle = palette.ink
  // Shrink both axes together so long gift names and codes retain their proportions.
  const fitLine = (value: string, weight: number, size: number, family: string, y: number) => {
    ctx.font = weight + ' ' + size + 'px ' + family
    const width = ctx.measureText(value).width
    if (width > available)
      ctx.font = weight + ' ' + Math.floor((size * available) / width) + 'px ' + family
    ctx.fillText(value, inset, y)
  }
  fitLine(typo(shortLabel), 290, 114, display, 418 + extra)
  ctx.font = '400 44px ' + sans
  lines.forEach((line, i) => ctx.fillText(line, inset, 498 + extra + 56 * i))
  ctx.beginPath()
  ctx.moveTo(inset, divider)
  ctx.lineTo(width - inset, divider)
  ctx.stroke()
  ctx.font = '400 34px ' + sans
  terms.forEach((line, i) => ctx.fillText(line, inset, divider + 70 + i * 48))
  for (const edge of [0, width]) {
    ctx.fillStyle = palette.notchBg
    ctx.beginPath()
    ctx.arc(edge, stubY, 48, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = palette.stubLabelInk
  ctx.font = '400 34px ' + sans
  ctx.fillText(
    voucher.codeMode === 'STATIC' ? 'Промокод акции' : 'Персональный промокод',
    inset,
    stubY + 92
  )
  ctx.fillStyle = palette.stubCodeInk
  fitLine(code, 600, 78, mono, stubY + 199)
  ctx.font = '400 34px ' + sans
  if (sample) ctx.fillText('Образец · не действует в клинике', inset, stubY + 281, available)
  else {
    ctx.strokeStyle = palette.stubRuleInk
    ctx.beginPath()
    ctx.moveTo(inset, stubY + 276)
    ctx.lineTo(width - inset, stubY + 276)
    ctx.stroke()
  }
  ctx.fillStyle = palette.stubRuleInk
  ctx.fillText('Re’Me Clinic     ' + clinicPhone, inset, stubY + 373)
  return toPng(canvas)
}
