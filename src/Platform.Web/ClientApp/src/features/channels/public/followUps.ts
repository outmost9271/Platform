import axios from 'axios'
import { loadModule, moduleMutationOptions } from '@Shared/api/moduleApi'
import { channelFollowUpsUrl, type ChannelHistory } from '../channels'

export { channelFollowUpsUrl }

export async function readChannelFollowUps(id: string) {
  const history = await loadModule<ChannelHistory>(channelFollowUpsUrl(id))
  if (history.channelId !== id) throw new Error('Unexpected channel in follow-up response')
  return history.items
}

export async function addChannelFollowUp(id: string, date: string, content: string, requestToken: string) {
  await axios.post(channelFollowUpsUrl(id), { date, content: content.trim() }, moduleMutationOptions(requestToken))
}
