import { Button, Group, Radio, Textarea } from '@mantine/core'
import { type FormEvent, useState } from 'react'
import { AppSelect } from '@Shared/ui/AppSelect'
import { account, contacts, money, projects, tickets, today, type Entry, type Panel } from './brief'

// Only the single-contact path is simulated. Never persist drafts or contact a business API.
type Draft = Pick<Entry, 'content' | 'next' | 'contact' | 'achieved'> & { type: Entry['type'] | null }
export const emptyDraft: Draft = { contact: '', content: '', next: '', type: null }

export function Composer({ draft, change, save }: {
  draft: Draft
  change: (data: Draft) => void
  save: (entry: Omit<Entry, 'id'>) => void
}) {
  const [checked, setChecked] = useState(false)
  const { type, contact, content, next, achieved } = draft
  const needsResult = type === '关键人突破' && achieved === undefined
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!type || !contact || !content.trim() || needsResult) {
      setChecked(true)
      return
    }
    save({ type, contact, content: content.trim(), next: next.trim(), achieved, date: today, author: '许言' })
    setChecked(false)
  }
  return <form className="lab-composer" onSubmit={submit} noValidate>
    <div className="lab-fields">
      <AppSelect label="跟进类型" placeholder="选择类型" data={['商机来源', '关键人突破']} value={type}
        allowDeselect={false} error={checked && !type && '请选择类型'}
        onChange={value => change({ ...draft, type: value as Draft['type'], achieved: undefined, contact: type ? '' : contact })} />
      <AppSelect label="联系人" placeholder="选择联系人" data={contacts.map(p => p.name)} value={contact || null}
        allowDeselect={false} disabled={!type && !contact} error={checked && !contact && '请选择联系人'}
        onChange={value => change({ ...draft, contact: value ?? '' })} />
    </div>
    {type === '关键人突破' && <Radio.Group label="突破结果" value={achieved === undefined ? '' : String(achieved)}
      error={checked && needsResult && '请选择突破结果'} onChange={value => change({ ...draft, achieved: value === 'true' })}>
      <Group mt={4}><Radio value="true" label="已达成" /><Radio value="false" label="未达成" /></Group>
    </Radio.Group>}
    <Textarea label="沟通内容" placeholder="这次谈了什么？" rows={4} maxLength={4000} value={content}
      error={checked && !content.trim() && '请填写沟通内容'} onChange={e => change({ ...draft, content: e.currentTarget.value })} />
    <Textarea label="下一步计划" placeholder="时间、联系人和要做的事（选填）" rows={2} maxLength={4000}
      value={next} onChange={e => change({ ...draft, next: e.currentTarget.value })} />
    <Group justify="space-between" data-form-actions>
      <small>仅供试填，刷新后清空</small>
      <Button type="submit" className="lab-save">保存跟进</Button>
    </Group>
  </form>
}

export function Details({ name, index, entries }: {
  name: Exclude<Panel, 'compose'>
  index?: number
  entries: Entry[]
}) {
  const items = {
    profile: [<section key="account">
      <strong>{account.name}</strong>
      <p>{account.alias} · {account.industry} · {account.status}</p>
      <p>{account.address}</p>
      <p>关联渠道　{account.channel}</p>
      <p>{account.note}</p>
    </section>],
    contacts: contacts.map(person => <section key={person.name}>
      <strong>{person.name}　{person.role}</strong>
      <p>{person.phone}　{person.email}</p>
    </section>),
    projects: projects.map(project => <section key={project.name}>
      <strong>{project.name}</strong>
      <p>{project.stage}　商机金额 ¥{money(project.amount)}　{project.contact}</p>
      <p>{project.note}</p>
    </section>),
    tickets: tickets.map(ticket => <section key={ticket.name}>
      <strong>{ticket.name} · {ticket.status}</strong>
      <p>联系人　{ticket.contact}</p>
      <p>{ticket.note}</p>
    </section>),
    history: entries.map(entry => <section key={entry.id}>
      <strong>{entry.contact} · {entry.type}{entry.type === '关键人突破' && (entry.achieved ? ' · 已达成' : ' · 未达成')}</strong>
      <small>{entry.date}　{entry.author}</small>
      <p>{entry.content}</p>
      {entry.next && <p className="lab-next">下一步　{entry.next}</p>}
    </section>),
  }[name]
  return <div className="lab-details">{index === undefined ? items : items[index]}</div>
}
