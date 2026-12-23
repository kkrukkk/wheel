/** How a guest claims the gift: on the page by phone, or in a Telegram or MAX bot of their choice. */
export const giftMethods = ['phone', 'messengers'] as const
export type GiftMethod = (typeof giftMethods)[number]
export const botChannels = ['max', 'telegram'] as const
export type BotChannel = (typeof botChannels)[number]
/** How a certificate was claimed: on the site by phone or in a bot. */
export type GiftChannel = 'phone' | BotChannel
export const giftLabels: Record<GiftMethod, string> = {
  phone: 'По телефону',
  messengers: 'MAX и Telegram',
}
export const botLabels: Record<BotChannel, string> = { telegram: 'Telegram', max: 'MAX' }
export const channelLabels: Record<GiftChannel, string> = { phone: 'По телефону', ...botLabels }

/** Drafts and versions saved before 20.12 used one value per bot or a phone-or-bot choice. */
export function readGiftMethod(value: unknown): unknown {
  return value === 'telegram' || value === 'max' || value === 'choice' ? 'messengers' : value
}

export function enabledBots(method: GiftMethod): BotChannel[] {
  return method === 'messengers' ? [...botChannels] : []
}
export function allowsWebClaim(method: GiftMethod) {
  return method === 'phone'
}
/** Bots a guest can pick on the page: the server's connected list, else the configured method. */
export function guestBotChannels(campaign: {
  giftMethod?: GiftMethod
  availableBots?: BotChannel[]
}): BotChannel[] {
  return campaign.availableBots ?? enabledBots(campaign.giftMethod ?? 'phone')
}
