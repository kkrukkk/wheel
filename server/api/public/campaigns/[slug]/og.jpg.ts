import { serveCampaignCover } from '../../../../utils/public-cover'

export default defineEventHandler((event) => serveCampaignCover(event, 'jpeg'))
