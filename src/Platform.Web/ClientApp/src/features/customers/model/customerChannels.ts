import type { ChannelOption } from '@Features/partners/public/channelOptions'

/** Links are a set: reordering or renaming a channel does not change membership. */
export function channelLinksChanged(original: ReadonlySet<string>, items: ChannelOption[]) {
  return items.length !== original.size || items.some(({ id }) => !original.has(id))
}

/** A refresh must not silently remove a selection or replace its name with a raw ID. */
export function channelChoices(options: ChannelOption[] | undefined, draft: ChannelOption[]) {
  const choices = new Map(options?.map((item) => [item.id, item]))
  const missing = draft.filter(({ id }) => !choices.has(id))
  for (const item of missing) choices.set(item.id, item)
  return {
    invalid: !!options && missing.length > 0,
    data: Array.from(choices, ([value, { fullName }]) => ({ value, label: fullName })),
    select: (ids: string[]) => ids.map((id) => choices.get(id)!),
  }
}
