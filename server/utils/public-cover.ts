import type { H3Event } from 'h3'
import { parseCampaignConfigs, publicWheel } from './campaign-mapper'
import { loadPublishedCampaign } from './public-campaign'
import { renderCampaignCover } from './og-image'
import { sha256Hex } from './crypto'

// Keep a bounded set of rendered public covers, including in-flight requests from link crawlers.
const images = new Map<string, Promise<Buffer>>()

export async function serveCampaignCover(event: H3Event, format: 'jpeg' | 'png') {
  assertMethod(event, ['GET', 'HEAD'])
  const { campaign, sectors } = loadPublishedCampaign(event)
  const { presetId, appearance } = parseCampaignConfigs(campaign)
  const { publicSectors } = publicWheel(campaign, sectors)
  const input = {
    presetId,
    appearance,
    sectors: publicSectors,
    isGuaranteedPrize: Boolean(campaign.is_guaranteed_prize),
  }
  const key = format + sha256Hex(JSON.stringify(input))
  let image = images.get(key)
  if (!image) {
    if (images.size >= 16) images.delete(images.keys().next().value!)
    image = renderCampaignCover(input, format)
    images.set(key, image)
    image.catch(() => {
      if (images.get(key) === image) images.delete(key)
    })
  }
  const buffer = await image
  setResponseHeader(event, 'Content-Type', 'image/' + format)
  setResponseHeader(event, 'Content-Length', buffer.length)
  setResponseHeader(event, 'X-Content-Type-Options', 'nosniff')
  setResponseHeader(event, 'Cache-Control', 'public, max-age=300')
  return event.method === 'HEAD' ? null : buffer
}
