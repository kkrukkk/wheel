import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import sharp from 'sharp'
import outlines from '../data/title-letters.json'
import {
  findBackdrop,
  HOLIDAY_LOGO,
  MANAGED_UPLOAD_PATH,
} from '../../shared/constants/campaign-art'
import { formatRuNumber, getPresetById, type CampaignPalette } from '../../shared/constants/presets'
import { MONOGRAM_PATH, WORDMARK_PATH } from '../../shared/constants/reme-wordmark'
import { BOW } from '../../shared/domain/gift-bow'
import { eventDayLabel, inviteEvent } from '../../shared/domain/invite'
import { mechanicCopy } from '../../shared/domain/mechanic'
import { SCRATCH_FIELDS, SCRATCH_SIGNS, scratchFoil } from '../../shared/domain/scratch'
import { typo } from '../../shared/domain/typography'
import { mixHex, pickAccessibleInk } from '../../shared/domain/wcag'
import {
  buildSlicePath,
  FEATURED_SECTOR,
  labelTurn,
  POINTER_GLINT,
  POINTER_PATH,
  polarToXY,
  WHEEL,
  wheelLabels,
  wheelMetal,
} from '../../shared/domain/wheel'
import { rimDetails } from '../../shared/domain/wheel-rim'
import type { LinkCover, QuizQuestion } from '../../shared/schemas/campaign'
import { getAppEnv } from './env'

const OG_FONT = "'DejaVu Sans', 'Liberation Sans', 'Segoe UI', Arial, sans-serif"

/** Every letter of the heading typeface as [advance, path]: 1000 units per em, capitals from 0 to 700. */
const LETTERS = outlines as unknown as Record<string, [number, string]>
/** Every kind of space and hyphen has one drawing. */
const plain = (text: string) => text.replace(/\s/gu, ' ').replace(/\u2011/gu, '-')
const known = (text: string) => Array.from(plain(text)).every((letter) => letter in LETTERS)
const advance = (text: string) =>
  Array.from(plain(text)).reduce((total, letter) => total + LETTERS[letter]![0], 0) / 1000

/** The server has no brand font installed, so its lettering is drawn. `y` is the baseline. */
function lettering(text: string, x: number, y: number, size: number, ink: string) {
  let pen = 0
  const letters = Array.from(plain(text)).map((letter) => {
    const [width, path] = LETTERS[letter]!
    const glyph = path && `<path transform="translate(${pen} 0)" d="${path}"/>`
    pen += width
    return glyph
  })
  const scale = size / 1000
  return `<g fill="${ink}" transform="translate(${x.toFixed(1)} ${(y - 0.7 * size).toFixed(1)}) scale(${scale.toFixed(4)})">${letters.join('')}</g>`
}

function escapeXml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/** Never fetch a URL from campaign data. Both roots are local to the release. */
const publicAssets = resolve(import.meta.dev ? 'public' : '.output/public')
function artworkFile(path: string | null | undefined, backdrop = false) {
  if (!path) return
  const file = MANAGED_UPLOAD_PATH.test(path)
    ? join(resolve(getAppEnv().UPLOADS_DIR), path.slice('/uploads/'.length))
    : backdrop && findBackdrop(path)
      ? join(publicAssets, path.slice(1))
      : undefined
  return file && existsSync(file) ? file : undefined
}

// Width, spacing and line breaks must be based on actual glyphs, including ₽.
// Fit a long unbroken word in the left column. Keep the CTA on one line.
const textStyles = {
  title: { limit: 60, family: 'Segoe UI Semibold,DejaVu Sans', size: 56, height: 173 },
  subtitle: { limit: 90, family: 'Segoe UI,DejaVu Sans', size: 28, height: 85 },
  cta: { limit: 32, family: 'Segoe UI Semibold,DejaVu Sans', size: 25, height: 34 },
}
/** Smaller sizes tried in turn; a block still too tall after the last one is scaled down whole. */
const textSteps = [0.86, 0.75, 0.64]

async function coverText(value: string, ink: string, role: keyof typeof textStyles) {
  const { limit, family, size, height } = textStyles[role]
  // Bind short words and amounts before looking for the last safe break.
  const chars = Array.from(typo(value.replace(/\s+/g, ' ').trim()))
  let label = chars.join('')
  if (chars.length > limit) {
    const prefix = chars
      .slice(0, limit - 1)
      .join('')
      .trimEnd()
    const space = prefix.lastIndexOf(' ')
    label = (space > limit * 0.65 ? prefix.slice(0, space) : prefix) + '…'
  }
  const text = escapeXml(label)
  const width = role === 'cta' ? 1600 : role === 'title' && label.length <= 26 ? 450 : 480
  // A long headline steps down in size and keeps the column width. Shrinking the whole
  // rendered block instead would squeeze it into a narrow strip of tiny words.
  let block = await renderText(text, ink, family + ' ' + size, width, role)
  for (const step of textSteps) {
    if (block.info.height <= height) break
    block = await renderText(text, ink, family + ' ' + Math.round(size * step), width, role)
  }
  return sharp(block.data)
    .resize({ width: role === 'cta' ? 408 : 480, height, fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer({ resolveWithObject: true })
}

function renderText(
  text: string,
  ink: string,
  font: string,
  width: number,
  role: keyof typeof textStyles
) {
  return sharp({
    text: {
      text: '<span foreground="' + ink + '">' + text + '</span>',
      font,
      rgba: true,
      width,
      spacing: role === 'title' ? 0 : 3,
      wrap: 'word-char',
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true })
}

/** Words in the brand's letters, as large as the lines in this space allow. */
function headlineLines(
  text: string,
  available: number,
  height: number,
  [largest, smallest]: readonly [number, number] = [72, 30]
) {
  const words = typo(text.replace(/\s+/g, ' ').trim()).split(' ')
  if (!known(words.join(' '))) return
  for (let size = largest; size >= smallest; size -= 2) {
    const lines: string[] = []
    for (const word of words) {
      const line = lines.length ? lines.at(-1) + ' ' + word : word
      if (lines.length && advance(line) * size <= available) lines[lines.length - 1] = line
      else lines.push(word)
    }
    const step = size * 1.12
    if (lines.length * step <= height && lines.every((line) => advance(line) * size <= available))
      return { lines, size, step }
  }
}

function computeOfferSummary({ appearance, sectors, isGuaranteedPrize }: LinkCover): string {
  if (appearance.subtitle.trim()) return appearance.subtitle.trim()
  if (appearance.mechanic === 'invite') {
    const event = inviteEvent(appearance)
    return event ? eventDayLabel(event) : sectors[0]!.fullTitle || 'Подарок к визиту в Re’Me Clinic'
  }
  let ceiling = 0
  for (const sector of sectors) {
    if (sector.isDepleted) continue
    const amount = /^(\d+(?:[ \u00a0\u202f]\d{3})*)\s*₽$/u.exec(sector.shortLabel.trim())?.[1]
    if (amount) ceiling = Math.max(ceiling, Number(amount.replace(/\D/g, '')))
  }
  const detail = ceiling ? `сертификаты до ${formatRuNumber(ceiling)} ₽` : ''
  if (isGuaranteedPrize) {
    return detail ? `Подарок каждому · ${detail}` : 'Гарантированный подарок каждому участнику'
  }
  return detail
    ? `${detail.charAt(0).toUpperCase()}${detail.slice(1)}`
    : 'Подарочные сертификаты Re’Me Clinic'
}

/** The wheel of the page, at rest: the first prize stands under the pointer. */
function renderOgWheelSvg({ sectors, presetId, appearance }: LinkCover): string {
  const { centre, ring, disc, hub } = WHEEL
  const metal = wheelMetal(getPresetById(presetId).palette, appearance.rimStyle)
  const step = 360 / sectors.length
  // The first prize stands under the pointer.
  const angle = -step / 2
  const labels = wheelLabels(sectors, appearance.textMode)

  const wedges = sectors.map((sector, index) => {
    const fill = sector.isDepleted
      ? metal.depleted
      : sector.featured
        ? 'url(#bronze)'
        : sector.colorHex
    return `<path d="${buildSlicePath(centre, centre, disc, (index - 0.5) * step, (index + 0.5) * step)}" fill="${fill}" stroke="${metal.divider}" stroke-width="1.2"/>`
  })
  const names = sectors.map((sector, index) => {
    const label = labels[index]!
    const { lines, size } = label
    const ink = sector.isDepleted
      ? metal.depletedInk
      : sector.featured
        ? FEATURED_SECTOR.ink
        : pickAccessibleInk(sector.colorHex, '#1F1D1A', '#FBF6EA')
    const orbit = Math.hypot(label.x - centre, label.y - centre)
    const turn = label.mode === 'upright' ? 0 : labelTurn(label, angle) + angle
    const { x, y } = polarToXY(centre, centre, orbit, index * step)
    const words = lines
      .map((line, i) => {
        const baseline = y + (0.4 + (i - (lines.length - 1) / 2) * 1.05) * size
        if (known(line)) return lettering(line, x - (advance(line) * size) / 2, baseline, size, ink)
        return `<text x="${x.toFixed(1)}" y="${baseline.toFixed(1)}" text-anchor="middle" fill="${ink}" font-size="${(size * 0.86).toFixed(1)}" font-family="${OG_FONT}">${escapeXml(line)}</text>`
      })
      .join('')
    return `<g transform="rotate(${turn.toFixed(2)} ${x.toFixed(1)} ${y.toFixed(1)})">${words}</g>`
  })
  const detail = rimDetails(appearance.rimStyle, sectors.length)
  const engraving = detail.cuts.map(
    (cut) =>
      `<circle cx="${centre}" cy="${centre}" r="${detail.middle}" stroke-width="${cut.length}" stroke-dasharray="${cut.dash}" stroke-dashoffset="${cut.offset}" opacity="${cut.opacity}"/>`
  )
  if (detail.thread)
    engraving.push(`<path d="${detail.thread}" stroke-width="1.25" opacity=".87"/>`)
  const studs = detail.studs.map(
    ({ x, y, r }) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${metal.edge}"/>`
  )

  return `
    <g transform="translate(${WHEEL_X} 326) scale(1.09) translate(-${centre} -${centre})">
      <circle cx="${centre}" cy="${centre}" r="${ring}" fill="${metal.ring}"/>
      <g transform="rotate(${angle} ${centre} ${centre})">
        <g stroke="${metal.edge}" fill="none">${engraving.join('')}</g>
        ${studs.join('')}
      </g>
      ${wedges.join('')}
      <circle cx="${centre}" cy="${centre}" r="${disc}" fill="none" stroke="${metal.edge}" stroke-width="1.4"/>
      ${names.join('')}
      <circle cx="${centre}" cy="${centre}" r="${hub}" fill="${metal.hub}" stroke="${metal.divider}" stroke-width="2"/>
      <path transform="translate(224 236) scale(1.08) translate(-21 -20.5)" d="${MONOGRAM_PATH}" fill="${metal.hubInk}"/>
      <g transform="translate(${centre} 30) scale(1.75) translate(-12 -33)">
        <path d="${POINTER_PATH}" fill="${metal.pointer}" stroke="${metal.pointerEdge}" stroke-width="1.2"/>
        <path d="${POINTER_GLINT}" fill="none" stroke="#fffdf4" stroke-width="1.8" stroke-linecap="round" opacity=".85"/>
      </g>
    </g>`
}

/** Link previews and the editor share the same 1200 × 630 artwork. */
export async function renderCampaignCover(input: LinkCover, format: 'jpeg' | 'png' = 'jpeg') {
  const image = await composeCover(input)
  if (format === 'png') return image.png().toBuffer()

  // Compose once even for detailed photos which need stronger compression.
  const { data, info } = await image.removeAlpha().raw().toBuffer({ resolveWithObject: true })
  // Never the whole `info`: after a resize it says `premultiplied`, and the pixels, which have no
  // alpha any more, would be divided by one and come out as a flat yellow.
  const { width, height, channels } = info
  const pixels = sharp(data, { raw: { width, height, channels } })
  for (const quality of [90, 76, 55, 35]) {
    const jpeg = await pixels.jpeg({ quality, mozjpeg: true }).toBuffer()
    if (jpeg.length < 250_000) return jpeg
  }
  return pixels.jpeg({ quality: 22, mozjpeg: true }).toBuffer()
}

function letter(color: string) {
  return `<g transform="translate(${WHEEL_X - 250} 160) rotate(-6 250 155)">
    <rect x="0" y="15" width="500" height="314" rx="14" fill="#1c140b" opacity=".22"/>
    <rect width="500" height="314" rx="12" fill="${color}"/>
    <path d="M0 314L250 130L500 314" fill="#000" opacity=".15"/>
    <path d="M0 0L250 190L500 0" fill="#fff" fill-opacity=".1" stroke="#dec288"/>
    <circle cx="250" cy="174" r="53" fill="url(#bronze)"/>
    <circle cx="250" cy="174" r="44" fill="#eed197" stroke="#876439"/>
    <path transform="translate(195 132) scale(1.23)" d="${MONOGRAM_PATH}" fill="#5d4121"/>
  </g>`
}

/** Nine fields, as on the page. Three alike are already open, so the game explains itself. */
function scratchCard(color: string, paper: string, line: string) {
  const fields = Array.from({ length: SCRATCH_FIELDS }, (_, index) => {
    const x = 22 + (index % 3) * 155
    const y = 72 + Math.floor(index / 3) * 137
    if (index % 4 === 0)
      return `<rect x="${x}" y="${y}" width="146" height="128" rx="13" fill="${paper}"/>
        <path transform="translate(${x + 73 - 36} ${y + 64 - 36}) scale(1.5)" d="${SCRATCH_SIGNS.star}" fill="${line}"/>`
    return `<rect x="${x}" y="${y}" width="146" height="128" rx="13" fill="url(#foil)" stroke="#fff4cf" stroke-opacity=".6"/>
      <path transform="translate(${x + 73 - 44.8 * 1.4} ${y + 64 - 34 * 1.4}) scale(1.4)" d="${MONOGRAM_PATH}" fill="#6b4a1c" opacity=".62"/>`
  })
  return `<linearGradient id="foil" x1="0" y1=".1" x2="1" y2=".9">
      ${scratchFoil(color)
        .map(([offset, stop]) => `<stop offset="${offset}" stop-color="${stop}"/>`)
        .join('')}
    </linearGradient>
    <g transform="translate(${WHEEL_X - 250} 65)">
    <rect x="0" y="16" width="500" height="500" rx="18" fill="#1c140b" opacity=".22"/>
    <rect width="500" height="500" rx="16" fill="${color}"/>
    <path transform="translate(26 -8) scale(1.1)" d="${WORDMARK_PATH}" fill="${pickAccessibleInk(color, '#2c2013', '#fff6e2')}"/>
    ${fields.join('')}
  </g>`
}

/** The ticket of the page: the gift by its name, the ribbon and the stub where the phone goes. */
function ticket(label: string, palette: CampaignPalette) {
  const { paper, paperInk, deep, deepCta, bow, seal } = palette
  const size = Math.min(84, 312 / Math.max(1, advance(known(label) ? label : '')))
  const half = `<path d="${BOW.satin}" fill="${bow}" fill-rule="evenodd"/>
    <path d="${BOW.hollow}" fill="${mixHex(bow, deep, 0.38)}"/>
    <path d="${BOW.threads}" fill="none" stroke="${mixHex(bow, '#FFFFFF', 0.32)}" stroke-width=".6"/>`
  return `<g transform="translate(${WHEEL_X - 190} 60)">
    <rect y="16" width="380" height="500" rx="24" fill="#1c140b" opacity=".22"/>
    <rect width="380" height="500" rx="22" fill="${deep}"/>
    <path d="M0 22A22 22 0 0 1 22 0H358A22 22 0 0 1 380 22V286H0Z" fill="${paper}"/>
    <rect x="32" y="40" width="112" height="11" rx="5.5" fill="${paperInk}" opacity=".4"/>
    ${known(label) ? lettering(label, 32, 178, size, paperInk) : `<rect x="32" y="112" width="220" height="56" rx="10" fill="${paperInk}"/>`}
    <rect x="32" y="206" width="268" height="12" rx="6" fill="${paperInk}" opacity=".4"/>
    <rect x="32" y="232" width="196" height="12" rx="6" fill="${paperInk}" opacity=".4"/>
    <circle cx="314" cy="66" r="37" fill="${seal}"/><circle cx="314" cy="66" r="27" fill="${paper}" opacity=".9"/>
    <path transform="translate(284 43) scale(.66)" d="${MONOGRAM_PATH}" fill="${seal}"/>
    <rect y="277" width="380" height="18" fill="${bow}"/>
    <g transform="translate(212 236) scale(1.2)">${half}<g transform="matrix(-1 0 0 1 120 0)">${half}</g>
      <path d="${BOW.knot}" fill="${mixHex(bow, deep, 0.18)}"/></g>
    <rect x="32" y="352" width="316" height="50" rx="12" fill="${paper}"/>
    <rect x="32" y="416" width="316" height="54" rx="12" fill="${deepCta}"/>
  </g>`
}

/** «Подбор»: the first question and its answers, on the ticket the guest will see. */
function questionTicket(question: QuizQuestion | undefined, palette: CampaignPalette) {
  const { paper, paperInk, deep } = palette
  const asked = question && headlineLines(question.text, 316, 128, [40, 22])
  const size = asked?.size ?? 0
  const lines = asked?.lines.map((line, i) =>
    lettering(line, 32, 76 + size * 0.86 + i * asked.step, size, paperInk)
  ) ?? [`<rect x="32" y="84" width="268" height="34" rx="9" fill="${paperInk}"/>`]
  const answers = (question?.answers ?? []).slice(0, 3).map(({ label }, i) => {
    const y = 262 + i * 80
    // A long answer would come out too small to read in a chat: a bar stands for it.
    const letters = known(label) ? Math.min(21, 276 / advance(label)) : 0
    const text =
      letters >= 16
        ? lettering(label, 52, y + 40, letters, paperInk)
        : `<rect x="52" y="${y + 26}" width="190" height="13" rx="6.5" fill="${paperInk}" opacity=".6"/>`
    return `<rect x="32" y="${y}" width="316" height="65" rx="12" fill="${paper}"/>${text}`
  })
  return `<g transform="translate(${WHEEL_X - 190} 60)">
    <rect y="16" width="380" height="500" rx="24" fill="#1c140b" opacity=".22"/>
    <rect width="380" height="500" rx="22" fill="${deep}"/>
    <path d="M0 22A22 22 0 0 1 22 0H358A22 22 0 0 1 380 22V226H0Z" fill="${paper}"/>
    <rect x="32" y="40" width="112" height="11" rx="5.5" fill="${paperInk}" opacity=".4"/>
    ${lines.join('')}${answers.join('')}
  </g>`
}

/** The holiday wordmark has dark letters: ivory on the panel, with its red trim kept, as on the page. */
function holidayLogo(png: Buffer, width: number, height: number) {
  return `<filter id="ivory" color-interpolation-filters="sRGB">
      <feColorMatrix values="0 0 0 0 1  -1.22 1.22 0 0 .97  -1.17 0 1.17 0 .92  0 0 0 1 0"/>
    </filter>
    <image x="${LEFT - 12}" y="${92 - Math.round(height / 2)}" width="${width}" height="${height}" filter="url(#ivory)" href="data:image/png;base64,${png.toString('base64')}"/>`
}

/** The picture continues behind the game, as on the wide campaign page. */
const WHEEL_X = 790
const LEFT = 72
const COLUMN = 480

async function composeCover(input: LinkCover) {
  const { presetId, appearance, sectors } = input
  const custom = artworkFile(appearance.ogImagePath)
  if (custom)
    return sharp(custom).resize(1200, 630, { fit: 'cover' }).flatten({ background: '#FAF8F4' })

  const { palette, envelope } = getPresetById(presetId)
  const photo = artworkFile(appearance.backgroundImagePath, true)
  const headline = appearance.headline || 'Подарки к вашему визиту'
  const drawn = headlineLines(headline, COLUMN, 200)
  const selectedLogo = artworkFile(appearance.logoImagePath)
  const festive = !selectedLogo && presetId === 'new-year-fir'
  const logoFile = selectedLogo ?? (festive ? join(publicAssets, HOLIDAY_LOGO.slice(1)) : undefined)
  const [title, subtitle, cta, logo] = await Promise.all([
    drawn ? null : coverText(headline, palette.ink, 'title'),
    coverText(computeOfferSummary(input), palette.soft, 'subtitle'),
    coverText(
      appearance.ctaLabel || mechanicCopy[appearance.mechanic].ctaLabel,
      palette.ctaInk,
      'cta'
    ),
    appearance.showLogo && logoFile && existsSync(logoFile)
      ? sharp(logoFile)
          .resize(184, 72, { fit: 'inside' })
          .png()
          .toBuffer({ resolveWithObject: true })
      : null,
  ])
  const titleHeight = drawn ? drawn.lines.length * drawn.step : title!.info.height
  const titleTop = Math.round(
    (appearance.showLogo ? 306 : 262) - (titleHeight + subtitle.info.height + 26) / 2
  )
  const subtitleTop = Math.round(titleTop + titleHeight + 26)
  const ctaWidth = Math.max(258, cta.info.width + 72)
  const wordmark =
    !appearance.showLogo || logo
      ? ''
      : `<path transform="translate(${LEFT} 76) scale(1.6) translate(-21 -20.5)" d="${WORDMARK_PATH}" fill="${palette.ink}" />`

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="bronze" x1="0" y1="0" x2=".9" y2="1">
      ${FEATURED_SECTOR.stops.map(([offset, color]) => '<stop offset="' + offset + '" stop-color="' + color + '" />').join('')}
    </linearGradient>
    <linearGradient id="wash">
      <stop offset=".10" stop-color="${palette.block}"/>
      <stop offset=".43" stop-color="${palette.block}" stop-opacity=".93"/>
      <stop offset=".77" stop-color="${palette.block}" stop-opacity="0"/>
    </linearGradient>
    <radialGradient id="shade">
      <stop offset=".84" stop-color="#1e1408" stop-opacity=".34" />
      <stop offset="1" stop-color="#1e1408" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#wash)"/>
  <g transform="translate(${WHEEL_X} 315) scale(.8) translate(-${WHEEL_X} -315)">
  ${
    appearance.mechanic === 'wheel'
      ? `<circle cx="${WHEEL_X}" cy="340" r="316" fill="url(#shade)" />${renderOgWheelSvg(input)}`
      : appearance.mechanic === 'envelope'
        ? letter(envelope)
        : appearance.mechanic === 'invite'
          ? ticket(sectors[0]!.shortLabel, palette)
          : appearance.mechanic === 'quiz'
            ? questionTicket(appearance.quiz[0], palette)
            : scratchCard(envelope, palette.paper, palette.line)
  }
  </g>
  ${wordmark}
  ${festive && logo ? holidayLogo(logo.data, logo.info.width, logo.info.height) : ''}
  ${
    drawn?.lines
      .map((line, i) =>
        lettering(
          line,
          LEFT,
          titleTop + drawn.step * i + drawn.size * 0.86,
          drawn.size,
          palette.ink
        )
      )
      .join('') ?? ''
  }
  <rect x="${LEFT}" y="502" width="${ctaWidth}" height="66" rx="12" fill="${palette.cta}" />
</svg>`

  const picture = findBackdrop(appearance.backgroundImagePath)
  const background = photo
    ? sharp(photo)
        .resize(1200, 630, { fit: 'cover' })
        .flop(!!picture && parseInt(picture.position) < 50)
    : sharp({ create: { width: 1200, height: 630, channels: 3, background: palette.block } })
  return background.composite([
    { input: Buffer.from(svg) },
    ...(logo && !festive
      ? [
          {
            input: logo.data,
            left: LEFT,
            top: Math.round(92 - logo.info.height / 2),
          },
        ]
      : []),
    {
      input: cta.data,
      left: Math.round(LEFT + (ctaWidth - cta.info.width) / 2),
      top: Math.round(535 - cta.info.height / 2),
    },
    ...(title ? [{ input: title.data, left: LEFT, top: titleTop }] : []),
    { input: subtitle.data, left: LEFT, top: subtitleTop },
  ])
}
