import { backdropPath, findBackdrop, MANAGED_UPLOAD_PATH } from '~~/shared/constants/campaign-art'
import { getPresetById, type CampaignViewModel } from '~~/shared/constants/presets'

/** Use the same validated photograph and portrait crop on every screen of the campaign. */
export function campaignBackdrop(campaign?: CampaignViewModel | null) {
  const path = campaign?.backgroundImagePath
  const backdrop = findBackdrop(path)
  if (!path || !campaign || (!backdrop && !MANAGED_UPLOAD_PATH.test(path))) {
    return { style: { backgroundImage: 'var(--cmp-stage-glow)' } }
  }

  const matches = backdrop?.tone === getPresetById(campaign.presetId).tone
  const style: Record<string, string> = {
    '--campaign-photo': `url("${path}")`,
    '--campaign-position': backdrop?.position ?? 'center',
  }
  if (backdrop && matches) {
    style['--campaign-portrait'] = `url("${backdropPath(backdrop.id, 'portrait')}")`
  }
  if (!matches) {
    // Custom photos and mismatched presets need a stronger wash behind the form.
    style['--campaign-veil'] = '90%'
    style['--campaign-sheet-veil'] = '40%'
  }
  return {
    'data-backdrop': 'photo',
    'data-overlay': campaign.backgroundOverlay === false ? 'off' : undefined,
    'data-portrait': matches ? '' : undefined,
    style,
  }
}
