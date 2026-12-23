import {
  backdropPath,
  backdropWash,
  findBackdrop,
  MANAGED_UPLOAD_PATH,
} from '~~/shared/constants/campaign-art'
import {
  getPresetById,
  type CampaignPalette,
  type CampaignViewModel,
  type HeaderStyle,
} from '~~/shared/constants/presets'
import { contrastRatio, mixHex, pickAccessibleInk } from '~~/shared/domain/wcag'

/** The editor swatch and the public wordmark use the same pair of colours. */
export function headerColors(palette: CampaignPalette, style: HeaderStyle = 'plain') {
  const { block, ink, cta, ctaInk, deep, line } = palette
  if (style === 'plain') return { fill: block, ink }
  if (style === 'button') return { fill: cta, ink: ctaInk }
  const dark = contrastRatio(block, '#FFFFFF') > contrastRatio(block, '#000000')
  const fill =
    style === 'deeper'
      ? mixHex(block, '#000000', dark ? 0.5 : 0.26)
      : dark
        ? mixHex(deep, line, 0.055)
        : mixHex(block, deep, 0.18)
  return { fill, ink: pickAccessibleInk(fill, palette.paperInk, palette.paper) }
}

/** The palette as `--cmp-*` variables: `ctaHover` becomes `--cmp-cta-hover`. */
function themeVariables(presetId?: string | null): Record<string, string> {
  return Object.fromEntries(
    Object.entries(getPresetById(presetId).palette).map(([name, color]) => [
      '--cmp-' + name.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()),
      color,
    ])
  )
}

/** What every screen of a campaign puts on its root: the theme, its colours and its photograph. */
export function campaignTheme(
  campaign?: Pick<CampaignViewModel, 'presetId' | 'backgroundImagePath' | 'headerStyle'> | null,
  presetId?: string | null
) {
  const theme = getPresetById(campaign?.presetId ?? presetId)
  const path = campaign?.backgroundImagePath
  const backdrop = findBackdrop(path)
  const style = themeVariables(theme.id)
  const header = headerColors(theme.palette, campaign?.headerStyle)
  style['--cmp-header'] = header.fill
  style['--cmp-header-ink'] = header.ink
  style['--campaign-tint'] =
    backdropWash(backdrop?.preset === theme.id ? backdrop : undefined) * 100 + '%'
  if (path && (backdrop || MANAGED_UPLOAD_PATH.test(path))) {
    style['--campaign-photo'] = `url("${path}")`
    style['--campaign-portrait'] =
      `url("${backdrop ? backdropPath(backdrop.id, 'portrait') : path}")`
    style['--campaign-position'] = backdrop?.position ?? 'center'
  }
  return {
    'data-surface': 'campaign',
    'data-preset': theme.id,
    'data-backdrop': backdrop?.id,
    // The words and the wheel stand clear of it on a wide page.
    'data-subject': backdrop && parseInt(backdrop.position) < 50 ? 'left' : 'right',
    style,
  }
}
