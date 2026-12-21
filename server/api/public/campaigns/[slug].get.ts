import { getClinicSettingsRow } from '../../../utils/campaign-mapper'
import { getAppEnv } from '../../../utils/env'
import { guestCampaign, loadPublishedCampaign } from '../../../utils/public-campaign'
import { layoutVariant } from '../../../utils/layout-comparison'

export default defineEventHandler((event) => {
  const { sqlite, campaign, sectors } = loadPublishedCampaign(event)
  const settings = getClinicSettingsRow(sqlite)
  const env = getAppEnv()

  // Prevent browser caching stale stock / lifecycle status
  setResponseHeader(event, 'Cache-Control', 'no-store')

  const dto = guestCampaign(campaign, sectors, settings, Date.now(), env.ALTCHA_ENABLED)
  if (dto.appearance.compareLayouts && dto.publicState === 'wheel') {
    dto.appearance.pageLayout = layoutVariant(event, campaign.slug, true)!
  }
  return dto
})
