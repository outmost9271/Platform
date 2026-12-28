import type { Channel } from '../partners'

export type ChannelOption = Pick<Channel, 'id' | 'fullName'>
export const channelOptionsUrl = '/api/channels/options'
