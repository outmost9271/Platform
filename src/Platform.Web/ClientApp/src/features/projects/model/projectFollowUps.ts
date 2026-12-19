import type { Choice, ProjectFollowUpOptions, ProjectFollowUpPeople } from '../api/projectApi'

type Text = (zh: string, en: string) => string
export interface ProjectFollowUpDraft {
  date: string | null
  contactIds: string[]
  channels: { channelId: string; contactIds: string[] }[]
  content: string
  nextPlan: string
}

export const projectFollowUpTextLimit = 4000
export function projectFollowUpDraft(date: string): ProjectFollowUpDraft {
  return { date, contactIds: [], channels: [], content: '', nextPlan: '' }
}

export function hasProjectFollowUpChanges(draft: ProjectFollowUpDraft, initialDate: string) {
  return Boolean(draft.date !== initialDate || draft.content || draft.nextPlan || draft.contactIds.length || draft.channels.length)
}

export function selectProjectChannels(current: ProjectFollowUpDraft['channels'], ids: string[]) {
  const selected = new Map(current.map((channel) => [channel.channelId, channel]))
  return ids.map((channelId) => selected.get(channelId) ?? { channelId, contactIds: [] })
}

function availableIds(ids: string[], choices: Choice[]) {
  const available = new Set(choices.map(({ id }) => id))
  return ids.filter((id) => available.delete(id))
}

/** A fresh read may remove links or access. Never transfer people between channels. */
export function reconcileProjectFollowUp(draft: ProjectFollowUpDraft, options: ProjectFollowUpOptions): ProjectFollowUpDraft {
  const available = new Map(options.channels?.map((channel) => [channel.id, channel.contacts]))
  const channels = draft.channels.flatMap(({ channelId, contactIds }) => {
    const contacts = available.get(channelId)
    if (!contacts) return []
    available.delete(channelId)
    return [{ channelId, contactIds: availableIds(contactIds, contacts) }]
  })
  return { ...draft, contactIds: availableIds(draft.contactIds, options.contacts), channels }
}

export function projectFollowUpErrors(draft: ProjectFollowUpDraft, options: ProjectFollowUpOptions, text: Text = (zh) => zh) {
  const errors: Record<string, string> = {}
  const valid = reconcileProjectFollowUp(draft, options)
  if (!draft.date) errors.date = text('请选择跟进日期', 'Choose a follow-up date')
  if (!draft.contactIds.length && !draft.channels.length) {
    const field = !options.contacts.length && options.channels?.length ? 'channels' : 'contactIds'
    errors[field] = options.channels?.length
      ? text('客户联系人和渠道至少选择一项。', 'Choose at least one customer contact or channel.')
      : text('请至少选择一位客户联系人。', 'Choose at least one customer contact.')
  } else if (draft.contactIds.length !== valid.contactIds.length) {
    errors.contactIds = text('请重新选择有效的客户联系人。', 'Choose valid customer contacts.')
  }
  if (draft.channels.length !== valid.channels.length) {
    errors.channels = text('请重新选择有效的渠道。', 'Choose valid channels.')
  } else {
    valid.channels.forEach(({ contactIds }, index) => {
      if (!contactIds.length || contactIds.length !== draft.channels[index].contactIds.length) {
        errors[`channels.${index}.contactIds`] = text('请为该渠道至少选择一位联系人。', 'Choose at least one contact for this channel.')
      }
    })
  }
  if (!draft.content.trim()) errors.content = text('请填写跟进内容', 'Enter follow-up details')
  for (const field of ['content', 'nextPlan'] as const) {
    if (draft[field].length > projectFollowUpTextLimit) {
      errors[field] = text(`最多填写 ${projectFollowUpTextLimit} 字。`, `Enter up to ${projectFollowUpTextLimit} characters.`)
    }
  }
  return errors
}

export function projectFollowUpPayload(draft: ProjectFollowUpDraft, options: ProjectFollowUpOptions) {
  if (!Number.isSafeInteger(options.version) || options.version < 1 || Object.keys(projectFollowUpErrors(draft, options)).length) {
    throw new Error('Invalid project follow-up')
  }
  const { date, contactIds, channels, content, nextPlan } = draft
  return { version: options.version, date, contactIds, channels: channels.map(({ channelId, contactIds }) => ({ channelId, contactIds })),
    content: content.trim(), nextPlan: nextPlan.trim() }
}

export function projectFollowUpSummary(item: ProjectFollowUpPeople, canReadChannels: boolean, text: Text) {
  const names = (people: Choice[]) => people.map(({ name }) => name).join(text('、', ', '))
  const lines: string[] = []
  if (item.contacts.length) lines.push(text('客户联系人：', 'Customer contacts: ') + names(item.contacts))
  if (canReadChannels) {
    for (const channel of item.channels ?? []) {
      lines.push(text('渠道联系人 · ', 'Channel contacts · ') + channel.fullName + text('：', ': ') + names(channel.contacts))
    }
  }
  return lines
}
