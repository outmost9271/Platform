import { channelsUrl, type Channel } from '../channels'

export type ChannelOption = Pick<Channel, 'id' | 'fullName'>
export const channelOptionsUrl = `${channelsUrl}/options`
